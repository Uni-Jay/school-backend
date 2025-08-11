// scripts/seedDatabase.js
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const School = require('../models/School');
const User = require('../models/User');
const Class = require('../models/Class');
const Subject = require('../models/Subject');

async function seedDatabase() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    // Clear existing data
    await Promise.all([
      User.deleteMany({}),
      School.deleteMany({}),
      Class.deleteMany({}),
      Subject.deleteMany({})
    ]);

    // Create super admin
    const superAdmin = new User({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'super@admin.com',
      password: 'password123',
      role: 'super_admin',
      schoolId: new mongoose.Types.ObjectId(),
      isActive: true,
      isEmailVerified: true
    });
    await superAdmin.save();

    // Create sample school
    const school = new School({
      name: 'Demo High School',
      code: 'DHS001',
      type: 'private',
      contact: {
        email: 'info@demohigh.edu',
        phone: '+234-800-123-4567',
        address: {
          street: '123 Education Street',
          city: 'Lagos',
          state: 'Lagos',
          country: 'Nigeria',
          postalCode: '100001'
        }
      },
      settings: {
        academicYear: {
          start: new Date('2024-09-01'),
          end: new Date('2025-07-31')
        },
        terms: [
          { name: 'First Term', start: new Date('2024-09-01'), end: new Date('2024-12-15') },
          { name: 'Second Term', start: new Date('2025-01-15'), end: new Date('2025-04-15') },
          { name: 'Third Term', start: new Date('2025-04-30'), end: new Date('2025-07-31') }
        ],
        gradingSystem: 'percentage',
        currency: 'NGN'
      }
    });
    await school.save();

    // Create school admin
    const schoolAdmin = new User({
      firstName: 'School',
      lastName: 'Admin',
      email: 'admin@demohigh.edu',
      password: 'password123',
      role: 'school_super_admin',
      schoolId: school._id,
      isActive: true,
      isEmailVerified: true
    });
    await schoolAdmin.save();

    // Create subjects
    const subjects = await Subject.create([
      { name: 'Mathematics', code: 'MATH', category: 'core', schoolId: school._id },
      { name: 'English Language', code: 'ENG', category: 'core', schoolId: school._id },
      { name: 'Physics', code: 'PHY', category: 'core', schoolId: school._id },
      { name: 'Chemistry', code: 'CHEM', category: 'core', schoolId: school._id },
      { name: 'Biology', code: 'BIO', category: 'core', schoolId: school._id },
      { name: 'Computer Science', code: 'CS', category: 'elective', schoolId: school._id }
    ]);

    // Create classes
    const classes = await Class.create([
      { 
        name: 'SS1 A', 
        level: 'SS1', 
        section: 'A', 
        capacity: 40, 
        schoolId: school._id,
        subjects: subjects.map(s => s._id)
      },
      { 
        name: 'SS2 A', 
        level: 'SS2', 
        section: 'A', 
        capacity: 35, 
        schoolId: school._id,
        subjects: subjects.map(s => s._id)
      },
      { 
        name: 'SS3 A', 
        level: 'SS3', 
        section: 'A', 
        capacity: 30, 
        schoolId: school._id,
        subjects: subjects.map(s => s._id)
      }
    ]);

    // Create sample teacher
    const teacher = new User({
      firstName: 'John',
      lastName: 'Teacher',
      email: 'teacher@demohigh.edu',
      password: 'password123',
      role: 'teacher',
      schoolId: school._id,
      profile: {
        employeeId: 'TCH001',
        dateOfBirth: new Date('1985-05-15'),
        gender: 'male'
      },
      isActive: true,
      isEmailVerified: true
    });
    await teacher.save();

    // Assign teacher to subjects
    await Subject.updateMany(
      { _id: { $in: [subjects[0]._id, subjects[2]._id] } },
      { $push: { teachers: teacher._id } }
    );

    // Create sample students
    const students = [];
    for (let i = 1; i <= 10; i++) {
      const student = new User({
        firstName: `Student${i}`,
        lastName: 'Demo',
        email: `student${i}@demohigh.edu`,
        password: 'password123',
        role: 'student',
        schoolId: school._id,
        profile: {
          studentId: `STU00${i}`,
          admissionNumber: `ADM/2024/00${i}`,
          admissionDate: new Date('2024-09-01'),
          currentClass: classes[Math.floor(i / 4)]._id,
          dateOfBirth: new Date(`200${i % 8}-${(i % 12) + 1}-${(i % 28) + 1}`),
          gender: i % 2 === 0 ? 'male' : 'female'
        },
        isActive: true,
        isEmailVerified: true
      });
      students.push(student);
    }
    await User.insertMany(students);

    console.log('Database seeded successfully!');
    console.log('Login credentials:');
    console.log('Super Admin: super@admin.com / password123');
    console.log('School Admin: admin@demohigh.edu / password123');
    console.log('Teacher: teacher@demohigh.edu / password123');
    console.log('Students: student1@demohigh.edu to student10@demohigh.edu / password123');

  } catch (error) {
    console.error('Error seeding database:', error);
  } finally {
    mongoose.connection.close();
  }
}

if (require.main === module) {
  seedDatabase();
}

module.exports = seedDatabase;
