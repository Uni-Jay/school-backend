// models/Fee.js
const mongoose = require('mongoose');

const feeSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'School',
    required: true
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    required: true
  },
  term: String,
  academicYear: String,
  feeStructure: [{
    item: String,
    amount: Number,
    category: {
      type: String,
      enum: ['tuition', 'development', 'sports', 'library', 'transport', 'uniform', 'other']
    }
  }],
  totalAmount: Number,
  amountPaid: {
    type: Number,
    default: 0
  },
  balance: Number,
  payments: [{
    amount: Number,
    paymentMethod: {
      type: String,
      enum: ['cash', 'bank_transfer', 'card', 'online']
    },
    reference: String,
    date: Date,
    processedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  }],
  status: {
    type: String,
    enum: ['pending', 'partial', 'completed', 'overdue'],
    default: 'pending'
  },
  dueDate: Date
}, {
  timestamps: true
});

module.exports = mongoose.model('Fee', feeSchema);
