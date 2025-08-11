// routes/attendance.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const Class = require('../models/Class');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();



// Mark attendance (single or bulk)
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), [
  body('date').isISO8601().withMessage('Please provide a valid date'),
  body('type').isIn(['student', 'teacher']).withMessage('Type must be either student or teacher'),
  body('classId').optional().isMongoId().withMessage('Invalid class ID'),
  body('records').isArray({ min: 1 }).withMessage('At least one attendance record is required'),
  body('records.*.userId').isMongoId().withMessage('Invalid user ID in records'),
  body('records.*.status').isIn(['present', 'absent', 'late', 'excused']).withMessage('Invalid attendance status')
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      date,
      type,
      classId,
      records,
      schoolId,
      session = 'full_day', // morning, afternoon, full_day
      notes
    } = req.body;

    const attendanceDate = new Date(date);
    const effectiveSchoolId = schoolId || req.user.schoolId;

    // Verify users exist and belong to the school
    const userIds = records.map(r => r.userId);
    const users = await User.find({
      _id: { $in: userIds },
      schoolId: effectiveSchoolId,
      role: type === 'student' ? 'student' : { $in: ['teacher', 'school_admin', 'school_super_admin'] },
      isActive: true
    });

    if (users.length !== userIds.length) {
      return res.status(400).json({ error: 'Some users not found or invalid for this school' });
    }

    // If marking student attendance, verify class
    if (type === 'student' && classId) {
      const classData = await Class.findOne({
        _id: classId,
        schoolId: effectiveSchoolId,
        isActive: true
      });

      if (!classData) {
        return res.status(400).json({ error: 'Class not found' });
      }
    }

    // Check if attendance already exists for this date
    const existingAttendance = await Attendance.findOne({
      schoolId: effectiveSchoolId,
      date: {
        $gte: new Date(attendanceDate.setHours(0, 0, 0, 0)),
        $lt: new Date(attendanceDate.setHours(23, 59, 59, 999))
      },
      type,
      classId: classId || null
    });

    if (existingAttendance) {
      // Update existing attendance
      records.forEach(record => {
        const existingRecord = existingAttendance.records.find(
          r => r.userId.toString() === record.userId
        );

        if (existingRecord) {
          existingRecord.status = record.status;
          existingRecord.timeIn = record.timeIn || existingRecord.timeIn;
          existingRecord.timeOut = record.timeOut || existingRecord.timeOut;
          existingRecord.notes = record.notes || existingRecord.notes;
        } else {
          existingAttendance.records.push({
            userId: record.userId,
            status: record.status,
            timeIn: record.timeIn,
            timeOut: record.timeOut,
            notes: record.notes
          });
        }
      });

      existingAttendance.markedBy = req.user._id;
      existingAttendance.lastModified = new Date();
      if (notes) existingAttendance.notes = notes;

      await existingAttendance.save();
      
      const updatedAttendance = await Attendance.findById(existingAttendance._id)
        .populate('records.userId', 'firstName lastName profile.studentId profile.employeeId')
        .populate('classId', 'name level section')
        .populate('markedBy', 'firstName lastName');

      // Send real-time notification
      req.app.get('io').to(effectiveSchoolId.toString()).emit('attendance_updated', {
        attendance: updatedAttendance,
        type: 'update'
      });

      return res.json({
        message: 'Attendance updated successfully',
        attendance: updatedAttendance
      });
    }

    // Create new attendance record
    const attendance = new Attendance({
      schoolId: effectiveSchoolId,
      date: attendanceDate,
      type,
      classId: classId || null,
      session,
      records: records.map(record => ({
        userId: record.userId,
        status: record.status,
        timeIn: record.timeIn,
        timeOut: record.timeOut,
        notes: record.notes
      })),
      markedBy: req.user._id,
      notes
    });

    await attendance.save();

    const populatedAttendance = await Attendance.findById(attendance._id)
      .populate('records.userId', 'firstName lastName profile.studentId profile.employeeId profileImage')
      .populate('classId', 'name level section')
      .populate('markedBy', 'firstName lastName');

    // Send real-time notification
    req.app.get('io').to(effectiveSchoolId.toString()).emit('attendance_marked', {
      attendance: populatedAttendance,
      type: 'new'
    });

    res.status(201).json({
      message: 'Attendance marked successfully',
      attendance: populatedAttendance
    });
  } catch (error) {
    console.error('Mark attendance error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get attendance records
router.get('/', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      date,
      startDate,
      endDate,
      classId,
      userId,
      status,
      type,
      session,
      schoolId
    } = req.query;

    let filter = {};

    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    // Date filters
    if (date) {
      const targetDate = new Date(date);
      filter.date = {
        $gte: new Date(targetDate.setHours(0, 0, 0, 0)),
        $lt: new Date(targetDate.setHours(23, 59, 59, 999))
      };
    } else if (startDate && endDate) {
      filter.date = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    if (classId) filter.classId = classId;
    if (type) filter.type = type;
    if (session) filter.session = session;

    // If filtering by specific user
    if (userId) {
      filter['records.userId'] = userId;
    }

    // If filtering by status
    if (status) {
      filter['records.status'] = status;
    }

    const attendance = await Attendance.find(filter)
      .populate('records.userId', 'firstName lastName profile.studentId profile.employeeId profileImage')
      .populate('classId', 'name level section')
      .populate('markedBy', 'firstName lastName')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ date: -1 });

    const total = await Attendance.countDocuments(filter);

    res.json({
      attendance,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get attendance error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get student attendance summary
router.get('/student/:studentId/summary', auth, async (req, res) => {
  try {
    const { studentId } = req.params;
    const { startDate, endDate, term, academicYear } = req.query;

    // Verify student exists
    const student = await User.findOne({
      _id: studentId,
      role: 'student',
      isActive: true
    }).populate('profile.currentClass', 'name level section');

    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' &&
        req.user.schoolId.toString() !== student.schoolId.toString() &&
        req.user._id.toString() !== studentId &&
        req.user._id.toString() !== student.profile.parentId?.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Build date filter
    let dateFilter = {};
    if (startDate && endDate) {
      dateFilter = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    } else {
      // Default to current academic year or term
      const currentDate = new Date();
      const currentYear = currentDate.getFullYear();
      dateFilter = {
        $gte: new Date(`${currentYear}-01-01`),
        $lte: new Date(`${currentYear}-12-31`)
      };
    }

    const attendanceRecords = await Attendance.find({
      schoolId: student.schoolId,
      type: 'student',
      date: dateFilter,
      'records.userId': studentId
    }).select('date session records.$');

    // Calculate statistics
    const totalDays = attendanceRecords.length;
    const presentDays = attendanceRecords.filter(record => 
      record.records.some(r => r.userId.toString() === studentId && r.status === 'present')
    ).length;
    const absentDays = attendanceRecords.filter(record => 
      record.records.some(r => r.userId.toString() === studentId && r.status === 'absent')
    ).length;
    const lateDays = attendanceRecords.filter(record => 
      record.records.some(r => r.userId.toString() === studentId && r.status === 'late')
    ).length;
    const excusedDays = attendanceRecords.filter(record => 
      record.records.some(r => r.userId.toString() === studentId && r.status === 'excused')
    ).length;

    const attendancePercentage = totalDays > 0 ? ((presentDays + lateDays) / totalDays * 100).toFixed(2) : 0;

    // Group by month for trend analysis
    const monthlyData = {};
    attendanceRecords.forEach(record => {
      const month = record.date.toISOString().substring(0, 7); // YYYY-MM
      if (!monthlyData[month]) {
        monthlyData[month] = { total: 0, present: 0, absent: 0, late: 0, excused: 0 };
      }
      monthlyData[month].total++;
      
      const studentRecord = record.records.find(r => r.userId.toString() === studentId);
      if (studentRecord) {
        monthlyData[month][studentRecord.status]++;
      }
    });

    // Recent attendance (last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    const recentAttendance = await Attendance.find({
      schoolId: student.schoolId,
      type: 'student',
      date: { $gte: thirtyDaysAgo },
      'records.userId': studentId
    })
    .populate('classId', 'name level section')
    .select('date session classId records.$')
    .sort({ date: -1 })
    .limit(30);

    res.json({
      student: {
        id: student._id,
        name: `${student.firstName} ${student.lastName}`,
        studentId: student.profile.studentId,
        class: student.profile.currentClass
      },
      summary: {
        totalDays,
        presentDays,
        absentDays,
        lateDays,
        excusedDays,
        attendancePercentage: parseFloat(attendancePercentage)
      },
      monthlyTrend: Object.entries(monthlyData).map(([month, data]) => ({
        month,
        ...data,
        percentage: data.total > 0 ? ((data.present + data.late) / data.total * 100).toFixed(2) : 0
      })),
      recentAttendance: recentAttendance.map(record => ({
        date: record.date,
        session: record.session,
        class: record.classId,
        status: record.records[0]?.status,
        timeIn: record.records[0]?.timeIn,
        timeOut: record.records[0]?.timeOut,
        notes: record.records[0]?.notes
      })),
      dateRange: { startDate, endDate }
    });
  } catch (error) {
    console.error('Get student attendance summary error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get attendance report
router.get('/report', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      classId,
      type = 'student',
      format = 'json',
      schoolId
    } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'Start date and end date are required' });
    }

    let filter = {
      date: {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      },
      type
    };

    // School filter
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (classId) filter.classId = classId;

    const attendanceRecords = await Attendance.find(filter)
      .populate('records.userId', 'firstName lastName profile.studentId profile.employeeId')
      .populate('classId', 'name level section')
      .sort({ date: 1 });

    // Calculate overall statistics
    const totalRecords = attendanceRecords.reduce((sum, record) => sum + record.records.length, 0);
    const statusCounts = attendanceRecords.reduce((counts, record) => {
      record.records.forEach(r => {
        counts[r.status] = (counts[r.status] || 0) + 1;
      });
      return counts;
    }, {});

    const overallStats = {
      totalRecords,
      present: statusCounts.present || 0,
      absent: statusCounts.absent || 0,
      late: statusCounts.late || 0,
      excused: statusCounts.excused || 0,
      attendanceRate: totalRecords > 0 ? (((statusCounts.present || 0) + (statusCounts.late || 0)) / totalRecords * 100).toFixed(2) : 0
    };

    // Daily statistics
    const dailyStats = attendanceRecords.map(record => {
      const dayStats = record.records.reduce((stats, r) => {
        stats[r.status] = (stats[r.status] || 0) + 1;
        stats.total++;
        return stats;
      }, { total: 0, present: 0, absent: 0, late: 0, excused: 0 });

      return {
        date: record.date,
        class: record.classId,
        session: record.session,
        ...dayStats,
        attendanceRate: dayStats.total > 0 ? ((dayStats.present + dayStats.late) / dayStats.total * 100).toFixed(2) : 0
      };
    });

    // Class-wise statistics (if not filtered by specific class)
    const classStats = {};
    attendanceRecords.forEach(record => {
      if (record.classId) {
        const classKey = record.classId._id.toString();
        if (!classStats[classKey]) {
          classStats[classKey] = {
            class: record.classId,
            total: 0,
            present: 0,
            absent: 0,
            late: 0,
            excused: 0
          };
        }
        
        record.records.forEach(r => {
          classStats[classKey][r.status]++;
          classStats[classKey].total++;
        });
      }
    });

    Object.values(classStats).forEach(stat => {
      stat.attendanceRate = stat.total > 0 ? ((stat.present + stat.late) / stat.total * 100).toFixed(2) : 0;
    });

    const response = {
      summary: overallStats,
      dailyBreakdown: dailyStats,
      classBreakdown: Object.values(classStats),
      dateRange: { startDate, endDate },
      reportGenerated: new Date(),
      filters: { classId, type }
    };

    if (format === 'detailed') {
      response.detailedRecords = attendanceRecords;
    }

    res.json(response);
  } catch (error) {
    console.error('Generate attendance report error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get class attendance for a specific date
router.get('/class/:classId/date/:date', auth, async (req, res) => {
  try {
    const { classId, date } = req.params;

    // Verify class exists
    const classData = await Class.findById(classId).populate('students', 'firstName lastName profile.studentId profileImage');
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const targetDate = new Date(date);
    const attendance = await Attendance.findOne({
      classId,
      date: {
        $gte: new Date(targetDate.setHours(0, 0, 0, 0)),
        $lt: new Date(targetDate.setHours(23, 59, 59, 999))
      },
      type: 'student'
    }).populate('records.userId', 'firstName lastName profile.studentId profileImage');

    // Create attendance records for all students in class
    const studentAttendance = classData.students.map(student => {
      const attendanceRecord = attendance?.records.find(
        r => r.userId._id.toString() === student._id.toString()
      );

      return {
        student: {
          id: student._id,
          name: `${student.firstName} ${student.lastName}`,
          studentId: student.profile.studentId,
          profileImage: student.profileImage
        },
        status: attendanceRecord?.status || 'not_marked',
        timeIn: attendanceRecord?.timeIn,
        timeOut: attendanceRecord?.timeOut,
        notes: attendanceRecord?.notes
      };
    });

    const summary = studentAttendance.reduce((stats, record) => {
      if (record.status !== 'not_marked') {
        stats.total++;
        stats[record.status] = (stats[record.status] || 0) + 1;
      }
      return stats;
    }, { total: 0, present: 0, absent: 0, late: 0, excused: 0 });

    res.json({
      class: {
        id: classData._id,
        name: classData.name,
        level: classData.level,
        section: classData.section
      },
      date: targetDate,
      attendance: studentAttendance,
      summary,
      isMarked: !!attendance,
      markedBy: attendance?.markedBy,
      markedAt: attendance?.createdAt
    });
  } catch (error) {
    console.error('Get class attendance error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get today's attendance overview
router.get('/today/overview', auth, async (req, res) => {
  try {
    const { schoolId } = req.query;
    const today = new Date();
    const startOfDay = new Date(today.setHours(0, 0, 0, 0));
    const endOfDay = new Date(today.setHours(23, 59, 59, 999));

    let filter = {
      date: { $gte: startOfDay, $lte: endOfDay }
    };

    // School filter
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    // Get today's attendance
    const [studentAttendance, teacherAttendance] = await Promise.all([
      Attendance.find({ ...filter, type: 'student' })
        .populate('classId', 'name level section')
        .populate('records.userId', 'firstName lastName profile.studentId'),
      Attendance.find({ ...filter, type: 'teacher' })
        .populate('records.userId', 'firstName lastName profile.employeeId')
    ]);

    // Calculate student statistics
    const studentStats = studentAttendance.reduce((stats, record) => {
      record.records.forEach(r => {
        stats.total++;
        stats[r.status] = (stats[r.status] || 0) + 1;
      });
      return stats;
    }, { total: 0, present: 0, absent: 0, late: 0, excused: 0 });

    // Calculate teacher statistics
    const teacherStats = teacherAttendance.reduce((stats, record) => {
      record.records.forEach(r => {
        stats.total++;
        stats[r.status] = (stats[r.status] || 0) + 1;
      });
      return stats;
    }, { total: 0, present: 0, absent: 0, late: 0, excused: 0 });

    // Class-wise breakdown
    const classBreakdown = {};
    studentAttendance.forEach(record => {
      if (record.classId) {
        const classKey = record.classId._id.toString();
        if (!classBreakdown[classKey]) {
          classBreakdown[classKey] = {
            class: record.classId,
            total: 0,
            present: 0,
            absent: 0,
            late: 0,
            excused: 0
          };
        }
        
        record.records.forEach(r => {
          classBreakdown[classKey][r.status]++;
          classBreakdown[classKey].total++;
        });
      }
    });

    res.json({
      date: new Date(),
      students: {
        ...studentStats,
        attendanceRate: studentStats.total > 0 ? 
          (((studentStats.present || 0) + (studentStats.late || 0)) / studentStats.total * 100).toFixed(2) : 0
      },
      teachers: {
        ...teacherStats,
        attendanceRate: teacherStats.total > 0 ? 
          (((teacherStats.present || 0) + (teacherStats.late || 0)) / teacherStats.total * 100).toFixed(2) : 0
      },
      classSummary: Object.values(classBreakdown).map(cls => ({
        ...cls,
        attendanceRate: cls.total > 0 ? ((cls.present + cls.late) / cls.total * 100).toFixed(2) : 0
      }))
    });
  } catch (error) {
    console.error('Get today attendance overview error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update individual attendance record
router.put('/record/:attendanceId/user/:userId', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), [
  body('status').isIn(['present', 'absent', 'late', 'excused']).withMessage('Invalid attendance status')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { attendanceId, userId } = req.params;
    const { status, timeIn, timeOut, notes } = req.body;

    const attendance = await Attendance.findById(attendanceId);
    
    if (!attendance) {
      return res.status(404).json({ error: 'Attendance record not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== attendance.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Find and update the specific user's record
    const userRecord = attendance.records.find(r => r.userId.toString() === userId);
    
    if (!userRecord) {
      return res.status(404).json({ error: 'User record not found in attendance' });
    }

    userRecord.status = status;
    if (timeIn) userRecord.timeIn = timeIn;
    if (timeOut) userRecord.timeOut = timeOut;
    if (notes !== undefined) userRecord.notes = notes;

    attendance.lastModified = new Date();
    await attendance.save();

    const updatedAttendance = await Attendance.findById(attendance._id)
      .populate('records.userId', 'firstName lastName profile.studentId profile.employeeId')
      .populate('classId', 'name level section');

    res.json({
      message: 'Attendance record updated successfully',
      attendance: updatedAttendance
    });
  } catch (error) {
    console.error('Update attendance record error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete attendance record
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const attendance = await Attendance.findById(req.params.id);
    
    if (!attendance) {
      return res.status(404).json({ error: 'Attendance record not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== attendance.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await Attendance.findByIdAndDelete(req.params.id);

    res.json({ message: 'Attendance record deleted successfully' });
  } catch (error) {
    console.error('Delete attendance error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get attendance analytics
router.get('/analytics', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const { 
      startDate, 
      endDate, 
      classId, 
      type = 'student',
      schoolId 
    } = req.query;

    const defaultStartDate = new Date();
    defaultStartDate.setMonth(defaultStartDate.getMonth() - 3); // Last 3 months

    const start = startDate ? new Date(startDate) : defaultStartDate;
    const end = endDate ? new Date(endDate) : new Date();

    let filter = {
      date: { $gte: start, $lte: end },
      type
    };

    // School filter
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (classId) filter.classId = classId;

    // Aggregate attendance data
    const analytics = await Attendance.aggregate([
      { $match: filter },
      { $unwind: '$records' },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$date' } },
            status: '$records.status'
          },
          count: { $sum: 1 }
        }
      },
      {
        $group: {
          _id: '$_id.date',
          statusCounts: {
            $push: {
              status: '$_id.status',
              count: '$count'
            }
          },
          totalCount: { $sum: '$count' }
        }
      },
      { $sort: { '_id': 1 } }
    ]);

    // Weekly trends
    const weeklyTrends = await Attendance.aggregate([
      { $match: filter },
      { $unwind: '$records' },
      {
        $group: {
          _id: {
            week: { $week: '$date' },
            year: { $year: '$date' },
            status: '$records.status'
          },
          count: { $sum: 1 }
        }
      },
      {
        $group: {
          _id: { week: '$_id.week', year: '$_id.year' },
          statusCounts: {
            $push: {
              status: '$_id.status',
              count: '$count'
            }
          },
          totalCount: { $sum: '$count' }
        }
      },
      { $sort: { '_id.year': 1, '_id.week': 1 } }
    ]);

    res.json({
      dateRange: { startDate: start, endDate: end },
      dailyTrends: analytics,
      weeklyTrends,
      generatedAt: new Date()
    });
  } catch (error) {
    console.error('Get attendance analytics error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get attendance for a specific date
router.get('/:date', auth, async (req, res) => {
  try {
    const { date } = req.params;
    const targetDate = new Date(date);
    const startOfDay = new Date(targetDate.setHours(0, 0, 0, 0));
    const endOfDay = new Date(targetDate.setHours(23, 59, 59, 999));

    let filter = {
      date: { $gte: startOfDay, $lte: endOfDay },
      schoolId: req.user.schoolId
    };

    if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    const attendance = await Attendance.find(filter)
      .populate('records.userId', 'firstName lastName profile.studentId profile.employeeId')
      .populate('classId', 'name level section')
      .populate('markedBy', 'firstName lastName')
      .sort({ date: -1 });

    res.json(attendance);
  } catch (error) {
    console.error('Get attendance error:', error);
    res.status(500).json({ error: 'Server error' });
  }
}
);

module.exports = router;