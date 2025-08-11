// routes/timetable.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const Timetable = require('../models/Timetable');
const Class = require('../models/Class');
const Subject = require('../models/Subject');
const User = require('../models/User');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();




// Create timetable
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('schoolId').isMongoId().withMessage('Invalid school ID'),
  body('classId').isMongoId().withMessage('Invalid class ID'),
  body('term').trim().notEmpty().withMessage('Term is required'),
  body('academicYear').trim().notEmpty().withMessage('Academic year is required'),
  body('schedule').isArray().withMessage('Schedule must be an array'),
  body('schedule.*.day').isIn(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']).withMessage('Invalid day'),
  body('schedule.*.periods').isArray().withMessage('Periods must be an array'),
  body('schedule.*.periods.*.subjectId').optional().isMongoId().withMessage('Invalid subject ID'),
  body('schedule.*.periods.*.teacherId').optional().isMongoId().withMessage('Invalid teacher ID'),
  body('schedule.*.periods.*.startTime').matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).withMessage('Invalid start time format (HH:MM)'),
  body('schedule.*.periods.*.endTime').matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).withMessage('Invalid end time format (HH:MM)')
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      schoolId,
      classId,
      term,
      academicYear,
      schedule,
      effectiveDate,
      name
    } = req.body;

    // Verify class exists
    const classData = await Class.findOne({
      _id: classId,
      schoolId,
      isActive: true
    });

    if (!classData) {
      return res.status(400).json({ error: 'Class not found' });
    }

    // Validate subjects and teachers exist
    const subjectIds = [];
    const teacherIds = [];
    
    schedule.forEach(day => {
      day.periods.forEach(period => {
        if (period.subjectId) subjectIds.push(period.subjectId);
        if (period.teacherId) teacherIds.push(period.teacherId);
      });
    });

    if (subjectIds.length > 0) {
      const subjects = await Subject.find({
        _id: { $in: subjectIds },
        schoolId,
        isActive: true
      });

      if (subjects.length !== [...new Set(subjectIds)].length) {
        return res.status(400).json({ error: 'Some subjects not found or invalid' });
      }
    }

    if (teacherIds.length > 0) {
      const teachers = await User.find({
        _id: { $in: teacherIds },
        schoolId,
        role: 'teacher',
        isActive: true
      });

      if (teachers.length !== [...new Set(teacherIds)].length) {
        return res.status(400).json({ error: 'Some teachers not found or invalid' });
      }
    }

    // Check for existing timetable and update or create new
    let timetable = await Timetable.findOne({
      classId,
      term,
      academicYear,
      isActive: true
    });

    if (timetable) {
      // Archive the old timetable
      timetable.isActive = false;
      timetable.archivedAt = new Date();
      await timetable.save();
    }

    // Create new timetable
    timetable = new Timetable({
      schoolId,
      classId,
      term,
      academicYear,
      name: name || `${classData.name} - ${term} ${academicYear}`,
      schedule,
      effectiveDate: effectiveDate ? new Date(effectiveDate) : new Date(),
      createdBy: req.user._id
    });

    await timetable.save();

    const populatedTimetable = await Timetable.findById(timetable._id)
      .populate('classId', 'name level section')
      .populate('schedule.periods.subjectId', 'name code color')
      .populate('schedule.periods.teacherId', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName');

    // Send real-time notification
    req.app.get('io').to(schoolId.toString()).emit('timetable_created', {
      timetable: populatedTimetable,
      class: classData
    });

    res.status(201).json({
      message: 'Timetable created successfully',
      timetable: populatedTimetable
    });
  } catch (error) {
    console.error('Create timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get timetables
router.get('/', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      classId,
      term,
      academicYear,
      teacherId,
      isActive = true,
      schoolId
    } = req.query;

    let filter = { isActive: isActive === 'true' };

    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (classId) filter.classId = classId;
    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    // If filtering by teacher
    if (teacherId) {
      filter['schedule.periods.teacherId'] = teacherId;
    }

    const timetables = await Timetable.find(filter)
      .populate('classId', 'name level section capacity')
      .populate('schedule.periods.subjectId', 'name code color creditUnits')
      .populate('schedule.periods.teacherId', 'firstName lastName email profileImage')
      .populate('createdBy', 'firstName lastName')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ effectiveDate: -1 });

    const total = await Timetable.countDocuments(filter);

    res.json({
      timetables,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get timetables error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single timetable
router.get('/:id', auth, async (req, res) => {
  try {
    const timetable = await Timetable.findById(req.params.id)
      .populate('classId', 'name level section capacity students')
      .populate('schedule.periods.subjectId', 'name code color description creditUnits')
      .populate('schedule.periods.teacherId', 'firstName lastName email phone profileImage')
      .populate('createdBy', 'firstName lastName email');

    if (!timetable) {
      return res.status(404).json({ error: 'Timetable not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== timetable.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({ timetable });
  } catch (error) {
    console.error('Get timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get class timetable (current active)
router.get('/class/:classId/current', auth, async (req, res) => {
  try {
    const { classId } = req.params;
    const { term, academicYear } = req.query;

    // Verify class exists and user has access
    const classData = await Class.findById(classId);
    
    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== classData.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    let filter = {
      classId,
      isActive: true
    };

    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    const timetable = await Timetable.findOne(filter)
      .populate('classId', 'name level section')
      .populate('schedule.periods.subjectId', 'name code color')
      .populate('schedule.periods.teacherId', 'firstName lastName email profileImage')
      .sort({ effectiveDate: -1 });

    if (!timetable) {
      return res.status(404).json({ error: 'No active timetable found for this class' });
    }

    // Format response for easy frontend consumption
    const formattedSchedule = timetable.schedule.map(day => ({
      day: day.day,
      periods: day.periods.map(period => ({
        id: period._id,
        subject: period.subjectId,
        teacher: period.teacherId,
        startTime: period.startTime,
        endTime: period.endTime,
        room: period.room,
        type: period.type,
        notes: period.notes
      }))
    }));

    res.json({
      timetable: {
        id: timetable._id,
        class: timetable.classId,
        term: timetable.term,
        academicYear: timetable.academicYear,
        name: timetable.name,
        effectiveDate: timetable.effectiveDate,
        schedule: formattedSchedule
      }
    });
  } catch (error) {
    console.error('Get class timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get teacher timetable
router.get('/teacher/:teacherId', auth, async (req, res) => {
  try {
    const { teacherId } = req.params;
    const { term, academicYear, day } = req.query;

    // Verify teacher exists
    const teacher = await User.findOne({
      _id: teacherId,
      role: 'teacher',
      isActive: true
    });

    if (!teacher) {
      return res.status(404).json({ error: 'Teacher not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== teacher.schoolId.toString() &&
        req.user._id.toString() !== teacherId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    let filter = {
      'schedule.periods.teacherId': teacherId,
      isActive: true
    };

    if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    } else {
      filter.schoolId = teacher.schoolId;
    }

    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    const timetables = await Timetable.find(filter)
      .populate('classId', 'name level section')
      .populate('schedule.periods.subjectId', 'name code color')
      .populate('schedule.periods.teacherId', 'firstName lastName')
      .sort({ effectiveDate: -1 });

    // Compile teacher's schedule from all classes
    const teacherSchedule = [];
    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

    days.forEach(currentDay => {
      if (day && day !== currentDay) return;

      const dayPeriods = [];
      
      timetables.forEach(timetable => {
        const daySchedule = timetable.schedule.find(s => s.day === currentDay);
        if (daySchedule) {
          daySchedule.periods.forEach(period => {
            if (period.teacherId && period.teacherId._id.toString() === teacherId) {
              dayPeriods.push({
                id: period._id,
                class: timetable.classId,
                subject: period.subjectId,
                startTime: period.startTime,
                endTime: period.endTime,
                room: period.room,
                type: period.type,
                notes: period.notes,
                timetableId: timetable._id
              });
            }
          });
        }
      });

      // Sort periods by start time
      dayPeriods.sort((a, b) => a.startTime.localeCompare(b.startTime));

      teacherSchedule.push({
        day: currentDay,
        periods: dayPeriods
      });
    });

    // Calculate weekly workload
    const weeklyStats = {
      totalPeriods: teacherSchedule.reduce((sum, day) => sum + day.periods.length, 0),
      uniqueSubjects: [...new Set(teacherSchedule.flatMap(day => 
        day.periods.map(p => p.subject?._id?.toString()).filter(Boolean)
      ))].length,
      uniqueClasses: [...new Set(teacherSchedule.flatMap(day => 
        day.periods.map(p => p.class?._id?.toString()).filter(Boolean)
      ))].length
    };

    res.json({
      teacher: {
        id: teacher._id,
        name: `${teacher.firstName} ${teacher.lastName}`,
        email: teacher.email
      },
      schedule: teacherSchedule,
      statistics: weeklyStats,
      filters: { term, academicYear, day }
    });
  } catch (error) {
    console.error('Get teacher timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update timetable
router.put('/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('schedule').optional().isArray().withMessage('Schedule must be an array'),
  body('name').optional().trim().notEmpty().withMessage('Name cannot be empty')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const timetable = await Timetable.findById(req.params.id);
    
    if (!timetable) {
      return res.status(404).json({ error: 'Timetable not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== timetable.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // If updating schedule, validate subjects and teachers
    if (req.body.schedule) {
      const subjectIds = [];
      const teacherIds = [];
      
      req.body.schedule.forEach(day => {
        day.periods.forEach(period => {
          if (period.subjectId) subjectIds.push(period.subjectId);
          if (period.teacherId) teacherIds.push(period.teacherId);
        });
      });

      if (subjectIds.length > 0) {
        const subjects = await Subject.find({
          _id: { $in: subjectIds },
          schoolId: timetable.schoolId,
          isActive: true
        });

        if (subjects.length !== [...new Set(subjectIds)].length) {
          return res.status(400).json({ error: 'Some subjects not found or invalid' });
        }
      }

      if (teacherIds.length > 0) {
        const teachers = await User.find({
          _id: { $in: teacherIds },
          schoolId: timetable.schoolId,
          role: 'teacher',
          isActive: true
        });

        if (teachers.length !== [...new Set(teacherIds)].length) {
          return res.status(400).json({ error: 'Some teachers not found or invalid' });
        }
      }
    }

    // Update timetable
    Object.assign(timetable, req.body);
    timetable.lastModified = new Date();
    timetable.lastModifiedBy = req.user._id;

    await timetable.save();

    const updatedTimetable = await Timetable.findById(timetable._id)
      .populate('classId', 'name level section')
      .populate('schedule.periods.subjectId', 'name code color')
      .populate('schedule.periods.teacherId', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName')
      .populate('lastModifiedBy', 'firstName lastName');

    // Send real-time notification
    req.app.get('io').to(timetable.schoolId.toString()).emit('timetable_updated', {
      timetable: updatedTimetable
    });

    res.json({
      message: 'Timetable updated successfully',
      timetable: updatedTimetable
    });
  } catch (error) {
    console.error('Update timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Clone timetable
router.post('/:id/clone', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('term').trim().notEmpty().withMessage('Term is required for cloned timetable'),
  body('academicYear').trim().notEmpty().withMessage('Academic year is required for cloned timetable')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { term, academicYear, classId, name } = req.body;

    const originalTimetable = await Timetable.findById(req.params.id);
    
    if (!originalTimetable) {
      return res.status(404).json({ error: 'Original timetable not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== originalTimetable.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if timetable already exists for the target term/year/class
    const targetClassId = classId || originalTimetable.classId;
    const existingTimetable = await Timetable.findOne({
      classId: targetClassId,
      term,
      academicYear,
      isActive: true
    });

    if (existingTimetable) {
      return res.status(400).json({ 
        error: 'A timetable already exists for this class, term, and academic year' 
      });
    }

    // Clone the timetable
    const clonedTimetable = new Timetable({
      schoolId: originalTimetable.schoolId,
      classId: targetClassId,
      term,
      academicYear,
      name: name || `${originalTimetable.name} (Cloned)`,
      schedule: originalTimetable.schedule,
      effectiveDate: new Date(),
      createdBy: req.user._id,
      clonedFrom: originalTimetable._id
    });

    await clonedTimetable.save();

    const populatedClonedTimetable = await Timetable.findById(clonedTimetable._id)
      .populate('classId', 'name level section')
      .populate('schedule.periods.subjectId', 'name code color')
      .populate('schedule.periods.teacherId', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName');

    res.status(201).json({
      message: 'Timetable cloned successfully',
      timetable: populatedClonedTimetable
    });
  } catch (error) {
    console.error('Clone timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get timetable conflicts
router.get('/conflicts/check', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const { term, academicYear, schoolId } = req.query;

    let filter = {
      isActive: true
    };

    // School filter
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    const timetables = await Timetable.find(filter)
      .populate('classId', 'name level section')
      .populate('schedule.periods.subjectId', 'name code')
      .populate('schedule.periods.teacherId', 'firstName lastName');

    const conflicts = [];

    // Check for teacher conflicts (same teacher, same time, different classes)
    const teacherSchedules = {};
    
    timetables.forEach(timetable => {
      timetable.schedule.forEach(daySchedule => {
        daySchedule.periods.forEach(period => {
          if (period.teacherId) {
            const teacherId = period.teacherId._id.toString();
            const timeSlot = `${daySchedule.day}-${period.startTime}-${period.endTime}`;
            
            if (!teacherSchedules[teacherId]) {
              teacherSchedules[teacherId] = {};
            }
            
            if (!teacherSchedules[teacherId][timeSlot]) {
              teacherSchedules[teacherId][timeSlot] = [];
            }
            
            teacherSchedules[teacherId][timeSlot].push({
              timetable: timetable._id,
              class: timetable.classId,
              subject: period.subjectId,
              teacher: period.teacherId,
              day: daySchedule.day,
              startTime: period.startTime,
              endTime: period.endTime,
              room: period.room
            });
          }
        });
      });
    });

    // Find conflicts
    Object.entries(teacherSchedules).forEach(([teacherId, schedule]) => {
      Object.entries(schedule).forEach(([timeSlot, assignments]) => {
        if (assignments.length > 1) {
          conflicts.push({
            type: 'teacher_conflict',
            teacherId,
            teacher: assignments[0].teacher,
            timeSlot,
            conflictingAssignments: assignments
          });
        }
      });
    });

    // Check for room conflicts
    const roomSchedules = {};
    
    timetables.forEach(timetable => {
      timetable.schedule.forEach(daySchedule => {
        daySchedule.periods.forEach(period => {
          if (period.room) {
            const timeSlot = `${daySchedule.day}-${period.startTime}-${period.endTime}`;
            
            if (!roomSchedules[period.room]) {
              roomSchedules[period.room] = {};
            }
            
            if (!roomSchedules[period.room][timeSlot]) {
              roomSchedules[period.room][timeSlot] = [];
            }
            
            roomSchedules[period.room][timeSlot].push({
              timetable: timetable._id,
              class: timetable.classId,
              subject: period.subjectId,
              teacher: period.teacherId,
              day: daySchedule.day,
              startTime: period.startTime,
              endTime: period.endTime,
              room: period.room
            });
          }
        });
      });
    });

    // Find room conflicts
    Object.entries(roomSchedules).forEach(([room, schedule]) => {
      Object.entries(schedule).forEach(([timeSlot, assignments]) => {
        if (assignments.length > 1) {
          conflicts.push({
            type: 'room_conflict',
            room,
            timeSlot,
            conflictingAssignments: assignments
          });
        }
      });
    });

    res.json({
      conflicts,
      summary: {
        teacherConflicts: conflicts.filter(c => c.type === 'teacher_conflict').length,
        roomConflicts: conflicts.filter(c => c.type === 'room_conflict').length,
        totalConflicts: conflicts.length
      },
      filters: { term, academicYear }
    });
  } catch (error) {
    console.error('Check timetable conflicts error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Archive timetable
router.put('/:id/archive', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const timetable = await Timetable.findById(req.params.id);
    
    if (!timetable) {
      return res.status(404).json({ error: 'Timetable not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== timetable.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    timetable.isActive = false;
    timetable.archivedAt = new Date();
    timetable.archivedBy = req.user._id;
    await timetable.save();

    res.json({ message: 'Timetable archived successfully' });
  } catch (error) {
    console.error('Archive timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete timetable
router.delete('/:id', auth, authorize('super_admin', 'school_super_admin'), async (req, res) => {
  try {
    const timetable = await Timetable.findById(req.params.id);
    
    if (!timetable) {
      return res.status(404).json({ error: 'Timetable not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== timetable.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await Timetable.findByIdAndDelete(req.params.id);

    res.json({ message: 'Timetable deleted successfully' });
  } catch (error) {
    console.error('Delete timetable error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get weekly overview
router.get('/overview/weekly', auth, async (req, res) => {
  try {
    const { classIds, teacherId, term, academicYear, schoolId } = req.query;

    let filter = {
      isActive: true
    };

    // School filter
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    if (classIds) {
      const classIdArray = Array.isArray(classIds) ? classIds : [classIds];
      filter.classId = { $in: classIdArray };
    }

    if (teacherId) {
      filter['schedule.periods.teacherId'] = teacherId;
    }

    const timetables = await Timetable.find(filter)
      .populate('classId', 'name level section')
      .populate('schedule.periods.subjectId', 'name code color')
      .populate('schedule.periods.teacherId', 'firstName lastName');

    // Create weekly overview
    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const weeklyOverview = days.map(day => ({
      day,
      classes: []
    }));

    timetables.forEach(timetable => {
      timetable.schedule.forEach(daySchedule => {
        const dayOverview = weeklyOverview.find(d => d.day === daySchedule.day);
        if (dayOverview) {
          dayOverview.classes.push({
            class: timetable.classId,
            periods: daySchedule.periods.map(period => ({
              subject: period.subjectId,
              teacher: period.teacherId,
              startTime: period.startTime,
              endTime: period.endTime,
              room: period.room
            }))
          });
        }
      });
    });

    res.json({
      weeklyOverview,
      filters: { classIds, teacherId, term, academicYear }
    });
  } catch (error) {
    console.error('Get weekly overview error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;