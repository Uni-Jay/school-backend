// routes/schools.js
const express = require('express');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const School = require('../models/School');
const User = require('../models/User');
const { auth, authorize } = require('../middleware/auth');

const router = express.Router();



// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/logos/');
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({ 
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  }
});

// Create school (Super admin only)
router.post('/', auth, authorize('super_admin'), [
  body('name').trim().notEmpty(),
  body('code').trim().isLength({ min: 2, max: 10 }).toUpperCase(),
  body('type').isIn(['public', 'private'])
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, code, type, contact, settings } = req.body;

    // Check if school code already exists
    const existingSchool = await School.findOne({ code });
    if (existingSchool) {
      return res.status(400).json({ error: 'School code already exists' });
    }

    const school = new School({
      name,
      code,
      type,
      contact,
      settings
    });

    await school.save();

    res.status(201).json({
      message: 'School created successfully',
      school
    });
  } catch (error) {
    console.error('Create school error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all schools (Super admin only)
router.get('/', auth, authorize('super_admin'), async (req, res) => {
  try {
    const { page = 1, limit = 10, search, type, isActive } = req.query;
    
    let filter = {};
    
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { code: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (type) filter.type = type;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const schools = await School.find(filter)
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 });

    const total = await School.countDocuments(filter);

    res.json({
      schools,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get schools error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single school
router.get('/:id', auth, async (req, res) => {
  try {
    const school = await School.findById(req.params.id);
    
    if (!school) {
      return res.status(404).json({ error: 'School not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && req.user.schoolId.toString() !== school._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({ school });
  } catch (error) {
    console.error('Get school error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update school
router.put('/:id', auth, authorize('super_admin', 'school_super_admin'), [
  body('name').optional().trim().notEmpty(),
  body('type').optional().isIn(['public', 'private'])
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const school = await School.findById(req.params.id);
    
    if (!school) {
      return res.status(404).json({ error: 'School not found' });
    }

    // Check permissions
    if (req.user.role === 'school_super_admin' && req.user.schoolId.toString() !== school._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    Object.assign(school, req.body);
    await school.save();

    res.json({
      message: 'School updated successfully',
      school
    });
  } catch (error) {
    console.error('Update school error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Upload school logo
router.post('/:id/logo', auth, authorize('super_admin', 'school_super_admin'), upload.single('logo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const school = await School.findById(req.params.id);
    
    if (!school) {
      return res.status(404).json({ error: 'School not found' });
    }

    // Check permissions
    if (req.user.role === 'school_super_admin' && req.user.schoolId.toString() !== school._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    school.logo = req.file.path;
    await school.save();

    res.json({
      message: 'Logo uploaded successfully',
      logoUrl: school.logo
    });
  } catch (error) {
    console.error('Upload logo error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete school (Super admin only)
router.delete('/:id', auth, authorize('super_admin'), async (req, res) => {
  try {
    const school = await School.findById(req.params.id);
    
    if (!school) {
      return res.status(404).json({ error: 'School not found' });
    }

    // Check if school has users
    const userCount = await User.countDocuments({ schoolId: school._id });
    if (userCount > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete school with existing users. Transfer or delete users first.' 
      });
    }

    await School.findByIdAndDelete(req.params.id);

    res.json({ message: 'School deleted successfully' });
  } catch (error) {
    console.error('Delete school error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get school statistics
router.get('/:id/stats', auth, async (req, res) => {
  try {
    const school = await School.findById(req.params.id);
    
    if (!school) {
      return res.status(404).json({ error: 'School not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && req.user.schoolId.toString() !== school._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const stats = await Promise.all([
      User.countDocuments({ schoolId: school._id, role: 'student', isActive: true }),
      User.countDocuments({ schoolId: school._id, role: 'teacher', isActive: true }),
      User.countDocuments({ schoolId: school._id, role: 'parent', isActive: true }),
      require('../models/Class').countDocuments({ schoolId: school._id, isActive: true }),
      require('../models/Subject').countDocuments({ schoolId: school._id, isActive: true })
    ]);

    res.json({
      students: stats[0],
      teachers: stats[1],
      parents: stats[2],
      classes: stats[3],
      subjects: stats[4]
    });
  } catch (error) {
    console.error('Get school stats error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
