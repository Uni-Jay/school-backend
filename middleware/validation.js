// middleware/validation.js
const { body, param, query } = require('express-validator');

class ValidationRules {
  static createUser() {
    return [
      body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email'),
      body('firstName').trim().isLength({ min: 2, max: 50 }).withMessage('First name must be between 2 and 50 characters'),
      body('lastName').trim().isLength({ min: 2, max: 50 }).withMessage('Last name must be between 2 and 50 characters'),
      body('role').isIn(['school_super_admin', 'school_admin', 'teacher', 'student', 'parent']).withMessage('Invalid role'),
      body('phone').optional().isMobilePhone().withMessage('Please provide a valid phone number'),
      body('profile.dateOfBirth').optional().isISO8601().withMessage('Please provide a valid date of birth')
    ];
  }

  static createSchool() {
    return [
      body('name').trim().isLength({ min: 2, max: 100 }).withMessage('School name must be between 2 and 100 characters'),
      body('code').trim().isLength({ min: 2, max: 10 }).toUpperCase().withMessage('School code must be between 2 and 10 characters'),
      body('type').isIn(['public', 'private']).withMessage('School type must be either public or private'),
      body('contact.email').optional().isEmail().withMessage('Please provide a valid email'),
      body('contact.phone').optional().isMobilePhone().withMessage('Please provide a valid phone number')
    ];
  }

  static createClass() {
    return [
      body('name').trim().isLength({ min: 1, max: 50 }).withMessage('Class name is required'),
      body('level').trim().isLength({ min: 1, max: 20 }).withMessage('Level is required'),
      body('capacity').optional().isInt({ min: 1, max: 200 }).withMessage('Capacity must be between 1 and 200')
    ];
  }

  static createSubject() {
    return [
      body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Subject name must be between 2 and 100 characters'),
      body('code').trim().isLength({ min: 2, max: 10 }).toUpperCase().withMessage('Subject code must be between 2 and 10 characters'),
      body('category').isIn(['core', 'elective', 'vocational']).withMessage('Invalid category'),
      body('creditUnits').optional().isInt({ min: 1, max: 10 }).withMessage('Credit units must be between 1 and 10')
    ];
  }

  static markAttendance() {
    return [
      body('date').isISO8601().withMessage('Please provide a valid date'),
      body('type').isIn(['student', 'teacher']).withMessage('Type must be either student or teacher'),
      body('records').isArray({ min: 1 }).withMessage('At least one attendance record is required'),
      body('records.*.userId').isMongoId().withMessage('Invalid user ID'),
      body('records.*.status').isIn(['present', 'absent', 'late', 'excused']).withMessage('Invalid attendance status')
    ];
  }

  static createGrade() {
    return [
      body('studentId').isMongoId().withMessage('Invalid student ID'),
      body('classId').isMongoId().withMessage('Invalid class ID'),
      body('subjectId').isMongoId().withMessage('Invalid subject ID'),
      body('term').trim().isLength({ min: 1 }).withMessage('Term is required'),
      body('academicYear').trim().isLength({ min: 4 }).withMessage('Academic year is required'),
      body('assessments').isArray({ min: 1 }).withMessage('At least one assessment is required'),
      body('assessments.*.score').isNumeric().withMessage('Score must be a number'),
      body('assessments.*.maxScore').isNumeric().withMessage('Max score must be a number')
    ];
  }

  static pagination() {
    return [
      query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
      query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100')
    ];
  }

  static mongoId(field = 'id') {
    return param(field).isMongoId().withMessage(`Invalid ${field}`);
  }
}

module.exports = ValidationRules;
