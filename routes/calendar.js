// routes/calendar.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const Event = require('../models/Event');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();


// Create event
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), [
  body('title').trim().notEmpty(),
  body('startDate').isISO8601(),
  body('type').isIn(['holiday', 'exam', 'meeting', 'pta', 'sports', 'cultural', 'other'])
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      title,
      description,
      startDate,
      endDate,
      type,
      isPublicHoliday,
      location,
      participants,
      schoolId
    } = req.body;

    const event = new Event({
      schoolId: schoolId || req.user.schoolId,
      title,
      description,
      startDate: new Date(startDate),
      endDate: endDate ? new Date(endDate) : null,
      type,
      isPublicHoliday: Boolean(isPublicHoliday),
      location,
      participants,
      createdBy: req.user._id
    });

    await event.save();

    const populatedEvent = await Event.findById(event._id)
      .populate('participants', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName email');

    // Send real-time notification
    const schoolIdToEmit = schoolId || req.user.schoolId;
    req.app.get('io').to(schoolIdToEmit.toString()).emit('new_event', {
      event: populatedEvent
    });

    res.status(201).json({
      message: 'Event created successfully',
      event: populatedEvent
    });
  } catch (error) {
    console.error('Create event error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});
// Get events
router.get('/', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      startDate,
      endDate,
      type,
      schoolId
    } = req.query;

    let filter = {};

    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    // Date range filter
    if (startDate && endDate) {
      filter.startDate = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    } else if (startDate) {
      filter.startDate = { $gte: new Date(startDate) };
    } else if (endDate) {
      filter.startDate = { $lte: new Date(endDate) };
    }

    if (type) filter.type = type;
    filter.isActive = true;

    const events = await Event.find(filter)
      .populate('participants', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName email')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ startDate: 1 });

    const total = await Event.countDocuments(filter);

    res.json({
      events,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get events error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single event
router.get('/:id', auth, async (req, res) => {
  try {
    const event = await Event.findById(req.params.id)
      .populate('participants', 'firstName lastName email phone')
      .populate('createdBy', 'firstName lastName email');

    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        event.schoolId && 
        req.user.schoolId.toString() !== event.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({ event });
  } catch (error) {
    console.error('Get event error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update event
router.put('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), [
  body('title').optional().trim().notEmpty(),
  body('startDate').optional().isISO8601()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const event = await Event.findById(req.params.id);
    
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    // Check permissions
    const canEdit = req.user.role === 'super_admin' || 
                   (event.schoolId && req.user.schoolId.toString() === event.schoolId.toString()) ||
                   event.createdBy.toString() === req.user._id.toString();

    if (!canEdit) {
      return res.status(403).json({ error: 'Access denied' });
    }

    Object.assign(event, req.body);
    if (req.body.startDate) event.startDate = new Date(req.body.startDate);
    if (req.body.endDate) event.endDate = new Date(req.body.endDate);

    await event.save();

    const updatedEvent = await Event.findById(event._id)
      .populate('participants', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName email');

    res.json({
      message: 'Event updated successfully',
      event: updatedEvent
    });
  } catch (error) {
    console.error('Update event error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete event
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const event = await Event.findById(req.params.id);
    
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        event.schoolId &&
        req.user.schoolId.toString() !== event.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await Event.findByIdAndDelete(req.params.id);

    res.json({ message: 'Event deleted successfully' });
  } catch (error) {
    console.error('Delete event error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get public holidays
router.get('/holidays/public', async (req, res) => {
  try {
    const { year = new Date().getFullYear() } = req.query;

    const startOfYear = new Date(year, 0, 1);
    const endOfYear = new Date(year, 11, 31);

    const holidays = await Event.find({
      isPublicHoliday: true,
      startDate: {
        $gte: startOfYear,
        $lte: endOfYear
      },
      isActive: true
    }).sort({ startDate: 1 });

    res.json({ holidays });
  } catch (error) {
    console.error('Get public holidays error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
