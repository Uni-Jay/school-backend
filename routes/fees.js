// routes/fees.js
const express = require('express');
const { body, validationResult } = require('express-validator');
const Fee = require('../models/Fee');
const User = require('../models/User');
const Class = require('../models/Class');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();



// Create fee structure
router.post('/', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('schoolId').isMongoId(),
  body('studentId').isMongoId(),
  body('classId').isMongoId(),
  body('term').notEmpty(),
  body('academicYear').notEmpty(),
  body('feeStructure').isArray().notEmpty()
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
      term,
      academicYear,
      feeStructure,
      dueDate
    } = req.body;

    // Verify student, class exist
    const [student, classData] = await Promise.all([
      User.findOne({ _id: studentId, role: 'student', schoolId, isActive: true }),
      Class.findOne({ _id: classId, schoolId, isActive: true })
    ]);

    if (!student || !classData) {
      return res.status(400).json({ error: 'Invalid student or class' });
    }

    // Calculate total amount
    const totalAmount = feeStructure.reduce((sum, item) => sum + item.amount, 0);

    // Check if fee already exists
    let existingFee = await Fee.findOne({
      studentId,
      classId,
      term,
      academicYear
    });

    if (existingFee) {
      // Update existing fee
      existingFee.feeStructure = feeStructure;
      existingFee.totalAmount = totalAmount;
      existingFee.balance = totalAmount - existingFee.amountPaid;
      existingFee.dueDate = dueDate;
      await existingFee.save();
    } else {
      // Create new fee
      existingFee = new Fee({
        schoolId,
        studentId,
        classId,
        term,
        academicYear,
        feeStructure,
        totalAmount,
        balance: totalAmount,
        dueDate
      });
      await existingFee.save();
    }

    const populatedFee = await Fee.findById(existingFee._id)
      .populate('studentId', 'firstName lastName profile.studentId')
      .populate('classId', 'name level section');

    res.json({
      message: 'Fee structure created successfully',
      fee: populatedFee
    });
  } catch (error) {
    console.error('Create fee error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Record payment
router.post('/:id/payment', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), [
  body('amount').isNumeric().isFloat({ min: 0 }),
  body('paymentMethod').isIn(['cash', 'bank_transfer', 'card', 'online']),
  body('reference').optional().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { amount, paymentMethod, reference } = req.body;
    const fee = await Fee.findById(req.params.id);

    if (!fee) {
      return res.status(404).json({ error: 'Fee record not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== fee.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Validate payment amount
    if (amount > fee.balance) {
      return res.status(400).json({ error: 'Payment amount exceeds balance' });
    }

    // Record payment
    fee.payments.push({
      amount,
      paymentMethod,
      reference,
      date: new Date(),
      processedBy: req.user._id
    });

    fee.amountPaid += amount;
    fee.balance = fee.totalAmount - fee.amountPaid;

    // Update status
    if (fee.balance === 0) {
      fee.status = 'completed';
    } else if (fee.amountPaid > 0) {
      fee.status = 'partial';
    }

    await fee.save();

    const updatedFee = await Fee.findById(fee._id)
      .populate('studentId', 'firstName lastName profile.studentId')
      .populate('classId', 'name level section')
      .populate('payments.processedBy', 'firstName lastName');

    // Emit real-time update
    req.app.get('io').to(fee.schoolId.toString()).emit('payment_recorded', {
      fee: updatedFee,
      payment: fee.payments[fee.payments.length - 1]
    });

    res.json({
      message: 'Payment recorded successfully',
      fee: updatedFee
    });
  } catch (error) {
    console.error('Record payment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get fees
router.get('/', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      studentId,
      classId,
      term,
      academicYear,
      status,
      schoolId
    } = req.query;

    let filter = {};

    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (studentId) filter.studentId = studentId;
    if (classId) filter.classId = classId;
    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;
    if (status) filter.status = status;

    const fees = await Fee.find(filter)
      .populate('studentId', 'firstName lastName profile.studentId')
      .populate('classId', 'name level section')
      .populate('payments.processedBy', 'firstName lastName')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 });

    const total = await Fee.countDocuments(filter);

    res.json({
      fees,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get fees error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get student fees
router.get('/student/:studentId', auth, async (req, res) => {
  try {
    const { studentId } = req.params;
    const { term, academicYear } = req.query;

    // Verify student exists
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
        req.user._id.toString() !== studentId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    let filter = {
      studentId,
      schoolId: student.schoolId
    };

    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;

    const fees = await Fee.find(filter)
      .populate('classId', 'name level section')
      .populate('payments.processedBy', 'firstName lastName')
      .sort({ createdAt: -1 });

    // Calculate summary
    const totalAmount = fees.reduce((sum, fee) => sum + fee.totalAmount, 0);
    const totalPaid = fees.reduce((sum, fee) => sum + fee.amountPaid, 0);
    const totalBalance = fees.reduce((sum, fee) => sum + fee.balance, 0);

    res.json({
      student: {
        id: student._id,
        name: `${student.firstName} ${student.lastName}`,
        studentId: student.profile.studentId
      },
      fees,
      summary: {
        totalAmount,
        totalPaid,
        totalBalance
      }
    });
  } catch (error) {
    console.error('Get student fees error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Generate fee report
router.get('/report', auth, authorize('super_admin', 'school_super_admin', 'school_admin'), async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      classId,
      term,
      academicYear,
      status,
      schoolId
    } = req.query;

    let filter = {};

    // School filter
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (classId) filter.classId = classId;
    if (term) filter.term = term;
    if (academicYear) filter.academicYear = academicYear;
    if (status) filter.status = status;

    if (startDate && endDate) {
      filter.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const fees = await Fee.find(filter)
      .populate('studentId', 'firstName lastName profile.studentId')
      .populate('classId', 'name level section')
      .sort({ createdAt: -1 });

    // Calculate summary statistics
    const summary = {
      totalFees: fees.length,
      totalAmount: fees.reduce((sum, fee) => sum + fee.totalAmount, 0),
      totalPaid: fees.reduce((sum, fee) => sum + fee.amountPaid, 0),
      totalBalance: fees.reduce((sum, fee) => sum + fee.balance, 0),
      statusBreakdown: {
        pending: fees.filter(f => f.status === 'pending').length,
        partial: fees.filter(f => f.status === 'partial').length,
        completed: fees.filter(f => f.status === 'completed').length,
        overdue: fees.filter(f => f.status === 'overdue').length
      }
    };

    res.json({
      fees,
      summary,
      filters: {
        startDate,
        endDate,
        classId,
        term,
        academicYear,
        status
      }
    });
  } catch (error) {
    console.error('Generate fee report error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
