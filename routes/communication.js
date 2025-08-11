// routes/communication.js
const express = require('express');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const Message = require('../models/Message');
const User = require('../models/User');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();



// Configure multer for attachments
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/attachments/');
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit
  fileFilter: (req, file, cb) => {
    // Allow documents, images, and common file types
    const allowedTypes = /pdf|doc|docx|jpg|jpeg|png|gif|txt|zip/;
    const extname = allowedTypes.test(file.originalname.toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (mimetype && extname) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type'), false);
    }
  }
});

// Send message
router.post('/send', auth, [
  body('recipients').isArray().notEmpty(),
  body('content').trim().notEmpty(),
  body('type').optional().isIn(['message', 'announcement', 'notification']),
  body('priority').optional().isIn(['low', 'normal', 'high', 'urgent'])
], upload.array('attachments', 5), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      recipients,
      subject,
      content,
      type = 'message',
      priority = 'normal',
      isScheduled,
      scheduledFor
    } = req.body;

    // Verify recipients exist and belong to same school (if not super admin)
    let recipientUsers;
    if (req.user.role === 'super_admin') {
      recipientUsers = await User.find({
        _id: { $in: recipients },
        isActive: true
      });
    } else {
      recipientUsers = await User.find({
        _id: { $in: recipients },
        schoolId: req.user.schoolId,
        isActive: true
      });
    }

    if (recipientUsers.length !== recipients.length) {
      return res.status(400).json({ error: 'Some recipients not found or invalid' });
    }

    // Process attachments
    const attachments = req.files ? req.files.map(file => ({
      filename: file.originalname,
      url: file.path,
      size: file.size
    })) : [];

    const message = new Message({
      schoolId: req.user.schoolId,
      sender: req.user._id,
      recipients: recipients.map(id => ({ user: id })),
      type,
      subject,
      content,
      attachments,
      priority,
      isScheduled: Boolean(isScheduled),
      scheduledFor: isScheduled ? new Date(scheduledFor) : null
    });

    await message.save();

    const populatedMessage = await Message.findById(message._id)
      .populate('sender', 'firstName lastName email')
      .populate('recipients.user', 'firstName lastName email');

    // Send real-time notification to recipients
    recipientUsers.forEach(recipient => {
      req.app.get('io').to(recipient._id.toString()).emit('new_message', {
        message: populatedMessage,
        sender: {
          id: req.user._id,
          name: `${req.user.firstName} ${req.user.lastName}`
        }
      });
    });

    res.status(201).json({
      message: 'Message sent successfully',
      messageData: populatedMessage
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get messages (inbox)
router.get('/inbox', auth, async (req, res) => {
  try {
    const { page = 1, limit = 20, type, priority, isRead } = req.query;

    let filter = {
      'recipients.user': req.user._id
    };

    if (type) filter.type = type;
    if (priority) filter.priority = priority;
    if (isRead !== undefined) filter['recipients.isRead'] = isRead === 'true';

    const messages = await Message.find(filter)
      .populate('sender', 'firstName lastName email profileImage')
      .populate('recipients.user', 'firstName lastName email')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 });

    const total = await Message.countDocuments(filter);

    res.json({
      messages,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get inbox error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get sent messages
router.get('/sent', auth, async (req, res) => {
  try {
    const { page = 1, limit = 20, type, priority } = req.query;

    let filter = {
      sender: req.user._id
    };

    if (type) filter.type = type;
    if (priority) filter.priority = priority;

    const messages = await Message.find(filter)
      .populate('recipients.user', 'firstName lastName email')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 });

    const total = await Message.countDocuments(filter);

    res.json({
      messages,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get sent messages error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single message
router.get('/:id', auth, async (req, res) => {
  try {
    const message = await Message.findById(req.params.id)
      .populate('sender', 'firstName lastName email profileImage')
      .populate('recipients.user', 'firstName lastName email profileImage');

    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    // Check permissions
    const isRecipient = message.recipients.some(r => r.user._id.toString() === req.user._id.toString());
    const isSender = message.sender._id.toString() === req.user._id.toString();

    if (!isRecipient && !isSender) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Mark as read if user is recipient
    if (isRecipient) {
      const recipientIndex = message.recipients.findIndex(r => r.user._id.toString() === req.user._id.toString());
      if (!message.recipients[recipientIndex].isRead) {
        message.recipients[recipientIndex].isRead = true;
        message.recipients[recipientIndex].readAt = new Date();
        await message.save();
      }
    }

    res.json({ message });
  } catch (error) {
    console.error('Get message error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Mark messages as read
router.put('/mark-read', auth, [
  body('messageIds').isArray().notEmpty()
], async (req, res) => {
  try {
    const { messageIds } = req.body;

    await Message.updateMany(
      {
        _id: { $in: messageIds },
        'recipients.user': req.user._id
      },
      {
        $set: {
          'recipients.$.isRead': true,
          'recipients.$.readAt': new Date()
        }
      }
    );

    res.json({ message: 'Messages marked as read' });
  } catch (error) {
    console.error('Mark read error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get unread count
router.get('/unread/count', auth, async (req, res) => {
  try {
    const count = await Message.countDocuments({
      'recipients.user': req.user._id,
      'recipients.isRead': false
    });

    res.json({ count });
  } catch (error) {
    console.error('Get unread count error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Broadcast announcement (school admins only)
router.post('/broadcast', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('subject').trim().notEmpty(),
  body('content').trim().notEmpty(),
  body('targetRoles').optional().isArray(),
  body('targetClasses').optional().isArray()
], upload.array('attachments', 5), schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      subject,
      content,
      targetRoles = ['teacher', 'student', 'parent'],
      targetClasses = [],
      priority = 'normal',
      schoolId
    } = req.body;

    // Build recipient filter
    let recipientFilter = {
      schoolId: req.user.schoolId || schoolId,
      isActive: true,
      role: { $in: targetRoles }
    };

    if (targetClasses.length > 0) {
      recipientFilter['profile.currentClass'] = { $in: targetClasses };
    }

    const recipients = await User.find(recipientFilter).select('_id');

    if (recipients.length === 0) {
      return res.status(400).json({ error: 'No recipients found for the criteria' });
    }

    // Process attachments
    const attachments = req.files ? req.files.map(file => ({
      filename: file.originalname,
      url: file.path,
      size: file.size
    })) : [];

    const message = new Message({
      schoolId: req.user.schoolId || schoolId,
      sender: req.user._id,
      recipients: recipients.map(r => ({ user: r._id })),
      type: 'announcement',
      subject,
      content,
      attachments,
      priority
    });

    await message.save();

    // Send real-time notification
    req.app.get('io').to(req.user.schoolId.toString()).emit('new_announcement', {
      announcement: message,
      sender: {
        id: req.user._id,
        name: `${req.user.firstName} ${req.user.lastName}`
      }
    });

    res.status(201).json({
      message: 'Announcement broadcast successfully',
      recipientCount: recipients.length
    });
  } catch (error) {
    console.error('Broadcast error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
