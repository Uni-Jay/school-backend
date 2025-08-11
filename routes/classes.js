// routes/classes.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const Class = require('../models/Class');
const User = require('../models/User');
const Subject = require('../models/Subject');

const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();



// Create class
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('name').trim().notEmpty(),
  body('level').trim().notEmpty(),
  body('schoolId').isMongoId()
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, level, section, capacity, classTeacher, subjects, schoolId } = req.body;

    // Verify class teacher exists and is a teacher
    if (classTeacher) {
      const teacher = await User.findOne({ 
        _id: classTeacher, 
        role: 'teacher', 
        schoolId,
        isActive: true 
      });
      if (!teacher) {
        return res.status(400).json({ error: 'Invalid class teacher' });
      }
    }

    const newClass = new Class({
      name,
      level,
      section,
      capacity,
      classTeacher,
      subjects,
      schoolId
    });

    await newClass.save();

    const populatedClass = await Class.findById(newClass._id)
      .populate('classTeacher', 'firstName lastName email')
      .populate('subjects', 'name code')
      .populate('schoolId', 'name code');

    res.status(201).json({
      message: 'Class created successfully',
      class: populatedClass
    });
  } catch (error) {
    console.error('Create class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});
// Get classes
router.get('/', auth, async (req, res) => {
  try {
    const { page = 1, limit = 20, search, level, schoolId, isActive } = req.query;
    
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
        { level: { $regex: search, $options: 'i' } },
        { section: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (level) filter.level = level;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const classes = await Class.find(filter)
      .populate('classTeacher', 'firstName lastName email')
      .populate('subjects', 'name code')
      .populate('schoolId', 'name code')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ level: 1, name: 1 });

    const total = await Class.countDocuments(filter);

    // Get student count for each class
    const classesWithCounts = await Promise.all(
      classes.map(async (cls) => {
        const studentCount = await User.countDocuments({
          'profile.currentClass': cls._id,
          role: 'student',
          isActive: true
        });
        return {
          ...cls.toObject(),
          studentCount
        };
      })
    );

    res.json({
      classes: classesWithCounts,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get classes error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single class
router.get('/:id', auth, async (req, res) => {
  try {
    const classData = await Class.findById(req.params.id)
      .populate('classTeacher', 'firstName lastName email phone')
      .populate('subjects', 'name code description')
      .populate('schoolId', 'name code');
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Get students in this class
    const students = await User.find({
      'profile.currentClass': classData._id,
      role: 'student',
      isActive: true
    }).select('firstName lastName email profile.studentId');

    res.json({ 
      class: {
        ...classData.toObject(),
        students
      }
    });
  } catch (error) {
    console.error('Get class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update class
router.put('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('name').optional().trim().notEmpty(),
  body('level').optional().trim().notEmpty()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const classData = await Class.findById(req.params.id);
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Verify class teacher if provided
    if (req.body.classTeacher) {
      const teacher = await User.findOne({ 
        _id: req.body.classTeacher, 
        role: 'teacher', 
        schoolId: classData.schoolId,
        isActive: true 
      });
      if (!teacher) {
        return res.status(400).json({ error: 'Invalid class teacher' });
      }
    }

    Object.assign(classData, req.body);
    await classData.save();

    const updatedClass = await Class.findById(classData._id)
      .populate('classTeacher', 'firstName lastName email')
      .populate('subjects', 'name code')
      .populate('schoolId', 'name code');

    res.json({
      message: 'Class updated successfully',
      class: updatedClass
    });
  } catch (error) {
    console.error('Update class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Add students to class
router.post('/:id/students', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('studentIds').isArray().notEmpty()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { studentIds } = req.body;
    const classData = await Class.findById(req.params.id);
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Verify students exist and belong to same school
    const students = await User.find({
      _id: { $in: studentIds },
      role: 'student',
      schoolId: classData.schoolId,
      isActive: true
    });

    if (students.length !== studentIds.length) {
      return res.status(400).json({ error: 'Some students not found or invalid' });
    }

    // Update students' current class
    await User.updateMany(
      { _id: { $in: studentIds } },
      { 'profile.currentClass': classData._id }
    );

    res.json({ message: 'Students added to class successfully' });
  } catch (error) {
    console.error('Add students to class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Remove student from class
router.delete('/:id/students/:studentId', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const { id: classId, studentId } = req.params;
    const classData = await Class.findById(classId);
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Remove student from class
    await User.findByIdAndUpdate(studentId, {
      $unset: { 'profile.currentClass': 1 }
    });

    res.json({ message: 'Student removed from class successfully' });
  } catch (error) {
    console.error('Remove student from class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Add subjects to class
router.post('/:id/subjects', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('subjectIds').isArray().notEmpty()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { subjectIds } = req.body;
    const classData = await Class.findById(req.params.id);
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Verify subjects exist and belong to same school
    const subjects = await Subject.find({
      _id: { $in: subjectIds },
      schoolId: classData.schoolId,
      isActive: true
    });

    if (subjects.length !== subjectIds.length) {
      return res.status(400).json({ error: 'Some subjects not found or invalid' });
    }

    // Add subjects to class (avoid duplicates)
    classData.subjects = [...new Set([...classData.subjects, ...subjectIds])];
    await classData.save();

    const updatedClass = await Class.findById(classData._id)
      .populate('subjects', 'name code description');

    res.json({
      message: 'Subjects added to class successfully',
      class: updatedClass
    });
  } catch (error) {
    console.error('Add subjects to class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Remove subject from class
router.delete('/:id/subjects/:subjectId', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const { id: classId, subjectId } = req.params;
    const classData = await Class.findById(classId);
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Remove subject from class
    classData.subjects = classData.subjects.filter(
      sub => sub.toString() !== subjectId
    );
    await classData.save();

    res.json({ message: 'Subject removed from class successfully' });
  } catch (error) {
    console.error('Remove subject from class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete class
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin'), async (req, res) => {
  try {
    const classData = await Class.findById(req.params.id);
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if class has students
    const studentCount = await User.countDocuments({
      'profile.currentClass': classData._id,
      isActive: true
    });

    if (studentCount > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete class with enrolled students. Transfer students first.' 
      });
    }

    await Class.findByIdAndDelete(req.params.id);

    res.json({ message: 'Class deleted successfully' });
  } catch (error) {
    console.error('Delete class error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
