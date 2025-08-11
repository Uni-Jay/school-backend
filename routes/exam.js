// routes/exams.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const Exam = require('../models/Exam');
const Class = require('../models/Class');
const Subject = require('../models/Subject');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();


// Create exam
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('name').trim().notEmpty(),
  body('type').isIn(['continuous_assessment', 'mid_term', 'final', 'external']),
  body('schoolId').isMongoId(),
  body('subjects').isArray().notEmpty(),
  body('classes').isArray().notEmpty()
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      name,
      type,
      term,
      academicYear,
      startDate,
      endDate,
      subjects,
      classes,
      schoolId
    } = req.body;

    // Verify subjects and classes exist
    const [subjectCount, classCount] = await Promise.all([
      Subject.countDocuments({ _id: { $in: subjects.map(s => s.subject) }, schoolId }),
      Class.countDocuments({ _id: { $in: classes }, schoolId })
    ]);

    if (subjectCount !== subjects.length || classCount !== classes.length) {
      return res.status(400).json({ error: 'Some subjects or classes not found' });
    }

    const exam = new Exam({
      schoolId,
      name,
      type,
      term,
      academicYear,
      startDate: startDate ? new Date(startDate) : null,
      endDate: endDate ? new Date(endDate) : null,
      subjects,
      classes,
      createdBy: req.user._id
    });

    await exam.save();

    const populatedExam = await Exam.findById(exam._id)
      .populate('subjects.subject', 'name code')
      .populate('classes', 'name level section')
      .populate('createdBy', 'firstName lastName');

    res.status(201).json({
      message: 'Exam created successfully',
      exam: populatedExam
    });
  } catch (error) {
    console.error('Create exam error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get exams
router.get('/', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      type,
      status,
      term,
      academicYear,
      schoolId
    } = req.query;

    let filter = {};

    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (type) filter.type = type;
    if (status) filter.status = status;
    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    const exams = await Exam.find(filter)
      .populate('subjects.subject', 'name code')
      .populate('classes', 'name level section')
      .populate('createdBy', 'firstName lastName')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 });

    const total = await Exam.countDocuments(filter);

    res.json({
      exams,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get exams error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single exam
router.get('/:id', auth, async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id)
      .populate('subjects.subject', 'name code description')
      .populate('classes', 'name level section')
      .populate('createdBy', 'firstName lastName email');

    if (!exam) {
      return res.status(404).json({ error: 'Exam not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== exam.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({ exam });
  } catch (error) {
    console.error('Get exam error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update exam
router.put('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    
    if (!exam) {
      return res.status(404).json({ error: 'Exam not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== exam.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Update fields
    Object.assign(exam, req.body);
    if (req.body.startDate) exam.startDate = new Date(req.body.startDate);
    if (req.body.endDate) exam.endDate = new Date(req.body.endDate);

    await exam.save();

    const updatedExam = await Exam.findById(exam._id)
      .populate('subjects.subject', 'name code')
      .populate('classes', 'name level section')
      .populate('createdBy', 'firstName lastName');

    res.json({
      message: 'Exam updated successfully',
      exam: updatedExam
    });
  } catch (error) {
    console.error('Update exam error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete exam
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    
    if (!exam) {
      return res.status(404).json({ error: 'Exam not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== exam.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await Exam.findByIdAndDelete(req.params.id);

    res.json({ message: 'Exam deleted successfully' });
  } catch (error) {
    console.error('Delete exam error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get exam timetable
router.get('/:id/timetable', auth, async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id)
      .populate('subjects.subject', 'name code')
      .populate('classes', 'name level section');

    if (!exam) {
      return res.status(404).json({ error: 'Exam not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== exam.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Format timetable data
    const timetable = exam.subjects.map(subjectData => ({
      subject: subjectData.subject,
      date: subjectData.date,
      startTime: subjectData.startTime,
      endTime: subjectData.endTime,
      duration: subjectData.duration,
      room: subjectData.room,
      maxScore: subjectData.maxScore,
      instructions: subjectData.instructions
    })).sort((a, b) => new Date(a.date) - new Date(b.date));

    res.json({
      exam: {
        id: exam._id,
        name: exam.name,
        type: exam.type,
        startDate: exam.startDate,
        endDate: exam.endDate,
        classes: exam.classes
      },
      timetable
    });
  } catch (error) {
    console.error('Get exam timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
