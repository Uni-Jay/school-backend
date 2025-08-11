
// models/Grade.js
const mongoose = require('mongoose');

const gradeSchema = new mongoose.Schema({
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
  subjectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subject',
    required: true
  },
  term: String,
  academicYear: String,
  assessments: [{
    type: {
      type: String,
      enum: ['test', 'assignment', 'project', 'exam', 'quiz'],
      required: true
    },
    name: String,
    score: Number,
    maxScore: Number,
    weight: Number,
    date: Date
  }],
  totalScore: Number,
  grade: String,
  position: Number,
  remarks: String,
  enteredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Grade', gradeSchema);
