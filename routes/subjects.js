// routes/subjects.js
const express = require('express');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const Subject = require('../models/Subject');
const User = require('../models/User');
const Class = require('../models/Class');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();




// Configure multer for curriculum uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/curriculum/');
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({ 
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit for documents
  fileFilter: (req, file, cb) => {
    const allowedTypes = /pdf|doc|docx|ppt|pptx|txt/;
    const extname = allowedTypes.test(file.originalname.toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (mimetype && extname) {
      cb(null, true);
    } else {
      cb(new Error('Only document files are allowed'), false);
    }
  }
});

// Create subject
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('name').trim().notEmpty(),
  body('code').trim().isLength({ min: 2, max: 10 }).toUpperCase(),
  body('schoolId').isMongoId()
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, code, description, category, creditUnits, teachers, schoolId } = req.body;

    // Check if subject code already exists in school
    const existingSubject = await Subject.findOne({ code, schoolId });
    if (existingSubject) {
      return res.status(400).json({ error: 'Subject code already exists in this school' });
    }

    // Verify teachers exist and are teachers
    if (teachers && teachers.length > 0) {
      const validTeachers = await User.find({
        _id: { $in: teachers },
        role: 'teacher',
        schoolId,
        isActive: true
      });
      if (validTeachers.length !== teachers.length) {
        return res.status(400).json({ error: 'Some teachers not found or invalid' });
      }
    }

    const subject = new Subject({
      name,
      code,
      description,
      category,
      creditUnits,
      teachers,
      schoolId
    });

    await subject.save();

    const populatedSubject = await Subject.findById(subject._id)
      .populate('teachers', 'firstName lastName email')
      .populate('schoolId', 'name code');

    res.status(201).json({
      message: 'Subject created successfully',
      subject: populatedSubject
    });
  } catch (error) {
    console.error('Create subject error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get subjects
router.get('/', auth, async (req, res) => {
  try {
    const { page = 1, limit = 20, search, category, schoolId, isActive } = req.query;
    
    let filter = {};
    
    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }
    
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { code: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (category) filter.category = category;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const subjects = await Subject.find(filter)
      .populate('teachers', 'firstName lastName email')
      .populate('schoolId', 'name code')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ name: 1 });

    const total = await Subject.countDocuments(filter);

    res.json({
      subjects,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get subjects error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single subject
router.get('/:id', auth, async (req, res) => {
  try {
    const subject = await Subject.findById(req.params.id)
      .populate('teachers', 'firstName lastName email phone')
      .populate('schoolId', 'name code');
    
    if (!subject) {
      return res.status(404).json({ error: 'Subject not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== subject.schoolId._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Get classes that have this subject
    const classes = await Class.find({
      subjects: subject._id,
      isActive: true
    }).select('name level section');

    res.json({ 
      subject: {
        ...subject.toObject(),
        classes
      }
    });
  } catch (error) {
    console.error('Get subject error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update subject
router.put('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('name').optional().trim().notEmpty(),
  body('code').optional().trim().isLength({ min: 2, max: 10 }).toUpperCase()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const subject = await Subject.findById(req.params.id);
    
    if (!subject) {
      return res.status(404).json({ error: 'Subject not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== subject.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if new code conflicts
    if (req.body.code && req.body.code !== subject.code) {
      const existingSubject = await Subject.findOne({ 
        code: req.body.code, 
        schoolId: subject.schoolId,
        _id: { $ne: subject._id }
      });
      if (existingSubject) {
        return res.status(400).json({ error: 'Subject code already exists' });
      }
    }

    // Verify teachers if provided
    if (req.body.teachers) {
      const validTeachers = await User.find({
        _id: { $in: req.body.teachers },
        role: 'teacher',
        schoolId: subject.schoolId,
        isActive: true
      });
      if (validTeachers.length !== req.body.teachers.length) {
        return res.status(400).json({ error: 'Some teachers not found or invalid' });
      }
    }

    Object.assign(subject, req.body);
    await subject.save();

    const updatedSubject = await Subject.findById(subject._id)
      .populate('teachers', 'firstName lastName email')
      .populate('schoolId', 'name code');

    res.json({
      message: 'Subject updated successfully',
      subject: updatedSubject
    });
  } catch (error) {
    console.error('Update subject error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Upload curriculum document
router.post('/:id/curriculum', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), upload.single('document'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const { title } = req.body;
    const subject = await Subject.findById(req.params.id);
    
    if (!subject) {
      return res.status(404).json({ error: 'Subject not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== subject.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // For teachers, check if they teach this subject
    if (req.user.role === 'teacher' && !subject.teachers.includes(req.user._id)) {
      return res.status(403).json({ error: 'You are not assigned to teach this subject' });
    }

    subject.curriculum.push({
      title: title || req.file.originalname,
      document: req.file.path,
      uploadDate: new Date()
    });

    await subject.save();

    res.json({
      message: 'Curriculum document uploaded successfully',
      curriculum: subject.curriculum
    });
  } catch (error) {
    console.error('Upload curriculum error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete curriculum document
router.delete('/:id/curriculum/:curriculumId', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), async (req, res) => {
  try {
    const { id: subjectId, curriculumId } = req.params;
    const subject = await Subject.findById(subjectId);
    
    if (!subject) {
      return res.status(404).json({ error: 'Subject not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== subject.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // For teachers, check if they teach this subject
    if (req.user.role === 'teacher' && !subject.teachers.includes(req.user._id)) {
      return res.status(403).json({ error: 'You are not assigned to teach this subject' });
    }

    subject.curriculum = subject.curriculum.filter(
      doc => doc._id.toString() !== curriculumId
    );

    await subject.save();

    res.json({ message: 'Curriculum document deleted successfully' });
  } catch (error) {
    console.error('Delete curriculum error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Add teachers to subject
router.post('/:id/teachers', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('teacherIds').isArray().notEmpty()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { teacherIds } = req.body;
    const subject = await Subject.findById(req.params.id);
    
    if (!subject) {
      return res.status(404).json({ error: 'Subject not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== subject.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Verify teachers exist and belong to same school
    const teachers = await User.find({
      _id: { $in: teacherIds },
      role: 'teacher',
      schoolId: subject.schoolId,
      isActive: true
    });

    if (teachers.length !== teacherIds.length) {
      return res.status(400).json({ error: 'Some teachers not found or invalid' });
    }

    // Add teachers to subject (avoid duplicates)
    subject.teachers = [...new Set([...subject.teachers, ...teacherIds])];
    await subject.save();

    const updatedSubject = await Subject.findById(subject._id)
      .populate('teachers', 'firstName lastName email');

    res.json({
      message: 'Teachers added to subject successfully',
      subject: updatedSubject
    });
  } catch (error) {
    console.error('Add teachers to subject error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Remove teacher from subject
router.delete('/:id/teachers/:teacherId', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const { id: subjectId, teacherId } = req.params;
    const subject = await Subject.findById(subjectId);
    
    if (!subject) {
      return res.status(404).json({ error: 'Subject not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== subject.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Remove teacher from subject
    subject.teachers = subject.teachers.filter(
      teacher => teacher.toString() !== teacherId
    );
    await subject.save();

    res.json({ message: 'Teacher removed from subject successfully' });
  } catch (error) {
    console.error('Remove teacher from subject error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete subject
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin'), async (req, res) => {
  try {
    const subject = await Subject.findById(req.params.id);
    
    if (!subject) {
      return res.status(404).json({ error: 'Subject not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== subject.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if subject is used in any classes
    const classCount = await Class.countDocuments({
      subjects: subject._id,
      isActive: true
    });

    if (classCount > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete subject that is assigned to classes. Remove from classes first.' 
      });
    }

    await Subject.findByIdAndDelete(req.params.id);

    res.json({ message: 'Subject deleted successfully' });
  } catch (error) {
    console.error('Delete subject error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router