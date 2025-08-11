// models/Book.js
const mongoose = require('mongoose');

const bookSchema = new mongoose.Schema({
  schoolId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'School',
    required: true
  },
  title: {
    type: String,
    required: true
  },
  author: String,
  isbn: String,
  publisher: String,
  category: String,
  description: String,
  totalCopies: {
    type: Number,
    required: true,
    default: 1
  },
  availableCopies: Number,
  location: String,
  acquisitionDate: Date,
  cost: Number,
  coverImage: String,
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Book', bookSchema);
