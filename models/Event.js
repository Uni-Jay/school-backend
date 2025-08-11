// models/Event.js
const mongoose = require('mongoose');

const eventSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'School'
  },
  title: {
    type: String,
    required: true
  },
  description: String,
  startDate: {
    type: Date,
    required: true
  },
  endDate: Date,
  type: {
    type: String,
    enum: ['holiday', 'exam', 'meeting', 'pta', 'sports', 'cultural', 'other'],
    default: 'other'
  },
  isPublicHoliday: {
    type: Boolean,
    default: false
  },
  location: String,
  participants: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Event', eventSchema);
