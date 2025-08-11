// routes/users.js
const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const XLSX = require('xlsx');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const Class = require('../models/Class');
const { auth, authorize, schoolAuth } = require('../middleware/auth');
const EmailTemplates = require('../utils/emailTemplates');

const router = express.Router();




// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    if (file.fieldname === 'profileImage') {
      cb(null, 'uploads/profiles/');
    } else {
      cb(null, 'uploads/imports/');
    }
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({ 
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
});

// Create user
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('email').isEmail().normalizeEmail(),
  body('firstName').trim().notEmpty(),
  body('lastName').trim().notEmpty(),
  body('role').isIn(['school_super_admin', 'school_admin', 'teacher', 'student', 'parent']),
  body('schoolId').isMongoId()
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, firstName, lastName, role, schoolId, profile } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    // Generate temporary password
    const tempPassword = Math.random().toString(36).slice(-8);

    const user = new User({
      email,
      firstName,
      lastName,
      role,
      schoolId,
      password: tempPassword,
      profile
    });

    await user.save();

    // TODO: Send email with temporary password
    const emailData = EmailTemplates.welcomeEmail(user, tempPassword);
    // Assuming you have a function to send emails
    // Send email using your email service (e.g., nodemailer)
    await sendEmail(user.email, emailData.subject, emailData.html);



    res.status(201).json({
      message: 'User created successfully',
      user: {
        id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        schoolId: user.schoolId
      },
      tempPassword
    });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get users
router.get('/', auth, async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      search, 
      role, 
      schoolId,
      classId,
      isActive 
    } = req.query;
    
    let filter = {};
    
    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }
    
    if (search) {
      filter.$or = [
        { firstName: { $regex: search, $options: 'i' } },
        { lastName: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (role) filter.role = role;
    if (classId) filter['profile.currentClass'] = classId;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const users = await User.find(filter)
      .populate('schoolId', 'name code')
      .populate('profile.currentClass', 'name level')
      .populate('profile.parentId', 'firstName lastName email')
      .select('-password -twoFactorSecret')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 });

    const total = await User.countDocuments(filter);

    res.json({
      users,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single user
router.get('/:id', auth, async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
      .populate('schoolId', 'name code')
      .populate('profile.currentClass', 'name level section')
      .populate('profile.parentId', 'firstName lastName email phone')
      .select('-password -twoFactorSecret');
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== user.schoolId._id.toString() &&
        req.user._id.toString() !== user._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({ user });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update user
router.put('/:id', auth, [
  body('email').optional().isEmail().normalizeEmail(),
  body('firstName').optional().trim().notEmpty(),
  body('lastName').optional().trim().notEmpty()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check permissions
    const canEdit = req.user.role === 'super_admin' || 
                   (req.user.role === 'school_super_admin' && req.user.schoolId.toString() === user.schoolId.toString()) ||
                   (req.user.role === 'school_admin' && req.user.schoolId.toString() === user.schoolId.toString()) ||
                   req.user._id.toString() === user._id.toString();

    if (!canEdit) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Restrict role changes
    if (req.body.role && req.user.role !== 'super_admin' && req.user.role !== 'school_super_admin') {
      delete req.body.role;
    }

    Object.assign(user, req.body);
    if (req.body.profile) {
      Object.assign(user.profile, req.body.profile);
    }

    await user.save();

    const updatedUser = await User.findById(user._id)
      .populate('schoolId', 'name code')
      .populate('profile.currentClass', 'name level')
      .select('-password -twoFactorSecret');

    res.json({
      message: 'User updated successfully',
      user: updatedUser
    });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Upload profile image
router.post('/:id/profile-image', auth, upload.single('profileImage'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check permissions
    if (req.user._id.toString() !== user._id.toString() && 
        req.user.role !== 'super_admin' && 
        (req.user.role !== 'school_super_admin' || req.user.schoolId.toString() !== user.schoolId.toString())) {
      return res.status(403).json({ error: 'Access denied' });
    }

    user.profileImage = req.file.path;
    await user.save();

    res.json({
      message: 'Profile image uploaded successfully',
      imageUrl: user.profileImage
    });
  } catch (error) {
    console.error('Upload profile image error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Bulk import users
router.post('/bulk-import', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), upload.single('file'), schoolAuth, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const { schoolId } = req.body;
    const workbook = XLSX.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(worksheet);

    const results = {
      success: [],
      errors: []
    };

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      
      try {
        // Validate required fields
        if (!row.firstName || !row.lastName || !row.email || !row.role) {
          results.errors.push({
            row: i + 2,
            error: 'Missing required fields'
          });
          continue;
        }

        // Check if user exists
        const existingUser = await User.findOne({ email: row.email.toLowerCase() });
        if (existingUser) {
          results.errors.push({
            row: i + 2,
            error: 'Email already exists'
          });
          continue;
        }

        // Generate temporary password
        const tempPassword = Math.random().toString(36).slice(-8);

        const user = new User({
          firstName: row.firstName,
          lastName: row.lastName,
          email: row.email.toLowerCase(),
          role: row.role,
          schoolId: schoolId,
          password: tempPassword,
          phone: row.phone,
          profile: {
            dateOfBirth: row.dateOfBirth ? new Date(row.dateOfBirth) : null,
            gender: row.gender,
            studentId: row.studentId,
            employeeId: row.employeeId
          }
        });

        await user.save();
        
        results.success.push({
          row: i + 2,
          user: {
            name: `${user.firstName} ${user.lastName}`,
            email: user.email,
            tempPassword
          }
        });
        
      } catch (error) {
        results.errors.push({
          row: i + 2,
          error: error.message
        });
      }
    }

    res.json({
      message: 'Import completed',
      results
    });
  } catch (error) {
    console.error('Bulk import error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Change password
router.put('/:id/password', auth, [
  body('currentPassword').notEmpty(),
  body('newPassword').isLength({ min: 6 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check permissions
    if (req.user._id.toString() !== user._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Verify current password
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    user.password = newPassword;
    await user.save();

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Deactivate user
router.put('/:id/deactivate', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && req.user.schoolId.toString() !== user.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    user.isActive = false;
    await user.save();

    res.json({ message: 'User deactivated successfully' });
  } catch (error) {
    console.error('Deactivate user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete user
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && req.user.schoolId.toString() !== user.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await User.findByIdAndDelete(req.params.id);

    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;