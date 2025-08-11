// models/Message.js
const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'School',
    required: true
  },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  recipients: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    readAt: Date,
    isRead: {
      type: Boolean,
      default: false
    }
  }],
  type: {
    type: String,
    enum: ['message', 'announcement', 'notification'],
    default: 'message'
  },
  subject: String,
  content: {
    type: String,
    required: true
  },
  attachments: [{
    filename: String,
    url: String,
    size: Number
  }],
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
  isScheduled: Boolean,
  scheduledFor: Date
}, {
  timestamps: true
});

module.exports = mongoose.model('Message', messageSchema);
