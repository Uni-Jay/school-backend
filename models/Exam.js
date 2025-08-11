// models/Exam.js
const mongoose = require('mongoose');

const examSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'School',
    required: true
  },
  name: {
    type: String,
    required: true
  },
  type: {
    type: String,
    enum: ['continuous_assessment', 'mid_term', 'final', 'external'],
    required: true
  },
  term: String,
  academicYear: String,
  startDate: Date,
  endDate: Date,
  subjects: [{
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject'
    },
    date: Date,
    startTime: String,
    endTime: String,
    duration: Number,
    room: String,
    maxScore: Number,
    instructions: String
  }],
  classes: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  status: {
    type: String,
    enum: ['scheduled', 'ongoing', 'completed', 'cancelled'],
    default: 'scheduled'
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Exam', examSchema);
