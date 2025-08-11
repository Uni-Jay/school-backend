// routes/library.js
const express = require('express');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const Book = require('../models/Book');
const BookBorrow = require('../models/BookBorrow');
const User = require('../models/User');
const { auth, authorize, schoolAuth } = require('../middleware/auth');

const router = express.Router();


// Configure multer for book cover images
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/book-covers/');
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  }
});

// Add book
router.post('/books', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), [
  body('title').trim().notEmpty(),
  body('author').trim().notEmpty(),
  body('totalCopies').isInt({ min: 1 }),
  body('schoolId').isMongoId()
], schoolAuth, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      title,
      author,
      isbn,
      publisher,
      category,
      description,
      totalCopies,
      location,
      acquisitionDate,
      cost,
      schoolId
    } = req.body;

    const book = new Book({
      schoolId,
      title,
      author,
      isbn,
      publisher,
      category,
      description,
      totalCopies,
      availableCopies: totalCopies,
      location,
      acquisitionDate: acquisitionDate ? new Date(acquisitionDate) : new Date(),
      cost
    });

    await book.save();

    res.status(201).json({
      message: 'Book added successfully',
      book
    });
  } catch (error) {
    console.error('Add book error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get books
router.get('/books', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      search,
      category,
      author,
      isActive,
      schoolId
    } = req.query;

    let filter = {};

    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { author: { $regex: search, $options: 'i' } },
        { isbn: { $regex: search, $options: 'i' } }
      ];
    }

    if (category) filter.category = category;
    if (author) filter.author = { $regex: author, $options: 'i' };
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const books = await Book.find(filter)
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ title: 1 });

    const total = await Book.countDocuments(filter);

    res.json({
      books,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get books error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update book
router.put('/books/:id', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), async (req, res) => {
  try {
    const book = await Book.findById(req.params.id);
    
    if (!book) {
      return res.status(404).json({ error: 'Book not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== book.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // If total copies changed, adjust available copies
    if (req.body.totalCopies && req.body.totalCopies !== book.totalCopies) {
      const difference = req.body.totalCopies - book.totalCopies;
      book.availableCopies = Math.max(0, book.availableCopies + difference);
    }

    Object.assign(book, req.body);
    await book.save();

    res.json({
      message: 'Book updated successfully',
      book
    });
  } catch (error) {
    console.error('Update book error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Upload book cover
router.post('/books/:id/cover', auth, authorize('super_admin', 'school_super_admin', 'school_admin', 'teacher'), upload.single('cover'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const book = await Book.findById(req.params.id);
    
    if (!book) {
      return res.status(404).json({ error: 'Book not found' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== book.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    book.coverImage = req.file.path;
    await book.save();

    res.json({
      message: 'Cover image uploaded successfully',
      coverUrl: book.coverImage
    });
  } catch (error) {
    console.error('Upload cover error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Borrow book
router.post('/borrow', auth, [
  body('bookId').isMongoId(),
  body('borrowerId').isMongoId(),
  body('dueDate').isISO8601()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { bookId, borrowerId, dueDate } = req.body;

    // Verify book exists and is available
    const book = await Book.findOne({
      _id: bookId,
      isActive: true,
      availableCopies: { $gt: 0 }
    });

    if (!book) {
      return res.status(400).json({ error: 'Book not available for borrowing' });
    }

    // Verify borrower exists
    const borrower = await User.findOne({
      _id: borrowerId,
      schoolId: book.schoolId,
      isActive: true
    });

    if (!borrower) {
      return res.status(400).json({ error: 'Invalid borrower' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== book.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if borrower already has this book
    const existingBorrow = await BookBorrow.findOne({
      bookId,
      borrowerId,
      status: 'borrowed'
    });

    if (existingBorrow) {
      return res.status(400).json({ error: 'Borrower already has this book' });
    }

    // Create borrow record
    const borrow = new BookBorrow({
      schoolId: book.schoolId,
      bookId,
      borrowerId,
      dueDate: new Date(dueDate),
      issuedBy: req.user._id
    });

    await borrow.save();

    // Update book availability
    book.availableCopies -= 1;
    await book.save();

    const populatedBorrow = await BookBorrow.findById(borrow._id)
      .populate('bookId', 'title author isbn')
      .populate('borrowerId', 'firstName lastName profile.studentId profile.employeeId')
      .populate('issuedBy', 'firstName lastName');

    res.json({
      message: 'Book borrowed successfully',
      borrow: populatedBorrow
    });
  } catch (error) {
    console.error('Borrow book error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Return book
router.put('/return/:borrowId', auth, async (req, res) => {
  try {
    const { fineAmount = 0 } = req.body;
    
    const borrow = await BookBorrow.findById(req.params.borrowId)
      .populate('bookId')
      .populate('borrowerId', 'firstName lastName');

    if (!borrow) {
      return res.status(404).json({ error: 'Borrow record not found' });
    }

    if (borrow.status !== 'borrowed') {
      return res.status(400).json({ error: 'Book already returned' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== borrow.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Update borrow record
    borrow.returnDate = new Date();
    borrow.status = 'returned';
    borrow.fineAmount = fineAmount;
    borrow.returnedBy = req.user._id;

    // Check if overdue
    if (new Date() > borrow.dueDate) {
      borrow.status = 'overdue';
    }

    await borrow.save();

    // Update book availability
    const book = await Book.findById(borrow.bookId._id);
    book.availableCopies += 1;
    await book.save();

    const populatedBorrow = await BookBorrow.findById(borrow._id)
      .populate('bookId', 'title author')
      .populate('borrowerId', 'firstName lastName')
      .populate('returnedBy', 'firstName lastName');

    res.json({
      message: 'Book returned successfully',
      borrow: populatedBorrow
    });
  } catch (error) {
    console.error('Return book error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get borrowing records
router.get('/borrows', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      borrowerId,
      bookId,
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

    if (borrowerId) filter.borrowerId = borrowerId;
    if (bookId) filter.bookId = bookId;
    if (status) filter.status = status;

    const borrows = await BookBorrow.find(filter)
      .populate('bookId', 'title author isbn coverImage')
      .populate('borrowerId', 'firstName lastName profile.studentId profile.employeeId')
      .populate('issuedBy', 'firstName lastName')
      .populate('returnedBy', 'firstName lastName')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ borrowDate: -1 });

    const total = await BookBorrow.countDocuments(filter);

    res.json({
      borrows,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get borrows error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get overdue books
router.get('/overdue', auth, async (req, res) => {
  try {
    const { schoolId } = req.query;

    let filter = {
      status: 'borrowed',
      dueDate: { $lt: new Date() }
    };

    // School filter based on user role
    if (req.user.role === 'super_admin' && schoolId) {
      filter.schoolId = schoolId;
    } else if (req.user.role !== 'super_admin') {
      filter.schoolId = req.user.schoolId;
    }

    const overdueBooks = await BookBorrow.find(filter)
      .populate('bookId', 'title author')
      .populate('borrowerId', 'firstName lastName email phone')
      .sort({ dueDate: 1 });

    res.json({ overdueBooks });
  } catch (error) {
    console.error('Get overdue books error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Renew book
router.put('/renew/:borrowId', auth, [
  body('newDueDate').isISO8601()
], async (req, res) => {
  try {
    const { newDueDate } = req.body;
    
    const borrow = await BookBorrow.findById(req.params.borrowId);

    if (!borrow) {
      return res.status(404).json({ error: 'Borrow record not found' });
    }

    if (borrow.status !== 'borrowed') {
      return res.status(400).json({ error: 'Book is not currently borrowed' });
    }

    // Check renewal limit
    if (borrow.renewalCount >= 3) {
      return res.status(400).json({ error: 'Maximum renewal limit reached' });
    }

    // Check permissions
    if (req.user.role !== 'super_admin' && 
        req.user.schoolId.toString() !== borrow.schoolId.toString()) {
      return res.status(403).json({ error: 'Access denied' });
    }

    borrow.dueDate = new Date(newDueDate);
    borrow.renewalCount += 1;
    await borrow.save();

    const populatedBorrow = await BookBorrow.findById(borrow._id)
      .populate('bookId', 'title author')
      .populate('borrowerId', 'firstName lastName');

    res.json({
      message: 'Book renewed successfully',
      borrow: populatedBorrow
    });
  } catch (error) {
    console.error('Renew book error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
