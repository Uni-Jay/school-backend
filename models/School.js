const mongoose = require('mongoose');

const schoolSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true
  },
  type: {
    type: String,
    enum: ['public', 'private'],
    default: 'private'
  },
  logo: {
    type: String,
    default: null
  },
  contact: {
    email: String,
    phone: String,
    address: {
      street: String,
      city: String,
      state: String,
      country: { type: String, default: 'Nigeria' },
      postalCode: String
    }
  },
  isActive: {
    type: Boolean,
    default: true
  },
  settings: {
    academicYear: {
      start: Date,
      end: Date
    },
    terms: [{
      name: String,
      start: Date,
      end: Date
    }],
    gradingSystem: {
      type: String,
      enum: ['percentage', 'letter', 'points'],
      default: 'percentage'
    },
    currency: {
      type: String,
      default: 'NGN'
    }
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('School', schoolSchema);
