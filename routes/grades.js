// routes/grades.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const PDFLib = require('pdf-lib');
const Grade = require('../models/Grade');
const User = require('../models/User');
const Class = require('../models/Class');
const Subject = require('../models/Subject');
const { auth, authorize, schoolAuth } = require('../middleware/auth');
const { gradeCalculator } = require('../utils/gradeCalculator');

const router = express.Router();



// Create/Update grade
router.post('/', auth, authorize('teacher', 'school_admin', 'school_super_admin'), [
  body('schoolId').isMongoId(),
  body('studentId').isMongoId(),
  body('classId').isMongoId(),
  body('subjectId').isMongoId(),
  body('term').notEmpty(),
  body('academicYear').notEmpty(),
  body('assessments').isArray().notEmpty()
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      schoolId,
      studentId,
      classId,
      subjectId,
      term,
      academicYear,
      assessments,
      remarks
    } = req.body;

    // Verify student, class, and subject exist
    const [student, classData, subject] = await Promise.all([
      User.findOne({ _id: studentId, role: 'student', schoolId, isActive: true }),
      Class.findOne({ _id: classId, schoolId, isActive: true }),
      Subject.findOne({ _id: subjectId, schoolId, isActive: true })
    ]);

    if (!student || !classData || !subject) {
      return res.status(400).json({ error: 'Invalid student, class, or subject' });
    }

    // Check if teacher is assigned to this subject (for teacher role)
    if (req.user.role === 'teacher' && !subject.teachers.includes(req.user._id)) {
      return res.status(403).json({ error: 'You are not assigned to teach this subject' });
    }

    // Calculate total score
    const totalScore = assessments.reduce((sum, assessment) => {
      const weightedScore = (assessment.score / assessment.maxScore) * assessment.weight;
      return sum + weightedScore;
    }, 0);

    // Determine grade based on school's grading system
    const gradingSystem = classData.gradingSystem || 'percentage';
    const grade = gradeCalculator.calculateGrade(totalScore, gradingSystem);

    // Check if grade already exists
    let existingGrade = await Grade.findOne({
      studentId,
      classId,
      subjectId,
      term,
      academicYear
    });

    if (existingGrade) {
      // Update existing grade
      existingGrade.assessments = assessments;
      existingGrade.totalScore = totalScore;
      existingGrade.grade = grade;
      existingGrade.remarks = remarks;
      existingGrade.enteredBy = req.user._id;
      await existingGrade.save();
    } else {
      // Create new grade
      existingGrade = new Grade({
        schoolId,
        studentId,
        classId,
        subjectId,
        term,
        academicYear,
        assessments,
        totalScore,
        grade,
        remarks,
        enteredBy: req.user._id
      });
      await existingGrade.save();
    }

    const populatedGrade = await Grade.findById(existingGrade._id)
      .populate('studentId', 'firstName lastName profile.studentId')
      .populate('classId', 'name level section')
      .populate('subjectId', 'name code')
      .populate('enteredBy', 'firstName lastName');

    res.json({
      message: 'Grade saved successfully',
      grade: populatedGrade
    });
  } catch (error) {
    console.error('Create/Update grade error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get grades
router.get('/', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      studentId,
      classId,
      subjectId,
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

    // Teacher can only see grades for subjects they teach
    if (req.user.role === 'teacher') {
      const teacherSubjects = await Subject.find({
        teachers: req.user._id,
        schoolId: filter.schoolId
      }).select('_id');
      filter.subjectId = { $in: teacherSubjects.map(s => s._id) };
    }

    if (studentId) filter.studentId = studentId;
    if (classId) filter.classId = classId;
    if (subjectId) filter.subjectId = subjectId;
    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    const grades = await Grade.find(filter)
      .populate('studentId', 'firstName lastName profile.studentId')
      .populate('classId', 'name level section')
      .populate('subjectId', 'name code')
      .populate('enteredBy', 'firstName lastName')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ updatedAt: -1 });

    const total = await Grade.countDocuments(filter);

    res.json({
      grades,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get grades error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});
// Get student grades
router.get('/student/:studentId', auth, async (req, res) => {
  try {
    const { studentId } = req.params;
    const { term, academicYear, classId } = req.query;

    // Verify student exists and check permissions
    const student = await User.findOne({
      _id: studentId,
      role: 'student',
      isActive: true
    });

    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' &&
        req.user.schoolId.toString() !== student.schoolId.toString() &&
        req.user._id.toString() !== studentId &&
        (req.user.profile.parentId && req.user.profile.parentId.toString() !== req.user._id.toString())) {
      return res.status(403).json({ error: 'Access denied' });
    }

    let filter = {
      studentId,
      schoolId: student.schoolId
    };

    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;
    if (classId) filter.classId = classId;

    const grades = await Grade.find(filter)
      .populate('classId', 'name level section')
      .populate('subjectId', 'name code')
      .populate('enteredBy', 'firstName lastName')
      .sort({ 'subjectId.name': 1 });

    // Calculate overall performance
    const totalSubjects = grades.length;
    const totalScore = grades.reduce((sum, grade) => sum + (grade.totalScore || 0), 0);
    const averageScore = totalSubjects > 0 ? (totalScore / totalSubjects).toFixed(2) : 0;
    const overallGrade = calculateGrade(averageScore);

    res.json({
      student: {
        id: student._id,
         name: `${student.firstName} ${student.lastName}`,
        studentId: student.profile.studentId
      },
      grades,
      summary: {
        totalSubjects,
        averageScore,
        overallGrade
      }
    });
  } catch (error) {
    console.error('Get student grades error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Generate report card
router.get('/report-card/:studentId', auth, async (req, res) => {
  try {
    const { studentId } = req.params;
    const { term, academicYear, format = 'pdf' } = req.query;

    // Verify student exists
    const student = await User.findOne({
      _id: studentId,
      role: 'student',
      isActive: true
    }).populate('profile.currentClass').populate('schoolId');

    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' &&
        req.user.schoolId.toString() !== student.schoolId._id.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const grades = await Grade.find({
      studentId,
      term,
      academicYear
    }).populate('subjectId', 'name code');

    if (format === 'pdf') {
      // Generate PDF report card using PDFLib
      const pdfDoc = await PDFLib.PDFDocument.create();
      const page = pdfDoc.addPage();
      const { width, height } = page.getSize();

      // Add school header, student info, grades table, etc.
      // This is a simplified example
      page.drawText(`Report Card - ${student.firstName} ${student.lastName}`, {
        x: 50,
        y: height - 50,
        size: 20
      });

      const pdfBytes = await pdfDoc.save();

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=report-card-${studentId}.pdf`);
      res.send(Buffer.from(pdfBytes));
    } else {
      res.json({
        student: {
          id: student._id,
          name: `${student.firstName} ${student.lastName}`,
          studentId: student.profile.studentId,
          class: student.profile.currentClass
        },
        grades,
        term,
        academicYear
      });
    }
  } catch (error) {
    console.error('Generate report card error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete grade
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const grade = await Grade.findById(req.params.id);
    
    if (!grade) {
      return res.status(404).json({ error: 'Grade not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== grade.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await Grade.findByIdAndDelete(req.params.id);

    res.json({ message: 'Grade deleted successfully' });
  } catch (error) {
    console.error('Delete grade error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Helper function to calculate grade
function calculateGrade(score) {
  if (score >= 90) return 'A+';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

module.exports = router;
