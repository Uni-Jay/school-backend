// utils/notificationService.js
class NotificationService {
  constructor(io) {
    this.io = io;
  }

  // Send notification to specific user
  notifyUser(userId, type, title, message, data = {}) {
    this.io.to(userId.toString()).emit('notification', {
      type,
      title,
      message,
      data,
      timestamp: new Date()
    });
  }

  // Send notification to all users in a school
  notifySchool(schoolId, type, title, message, data = {}) {
    this.io.to(schoolId.toString()).emit('notification', {
      type,
      title,
      message,
      data,
      timestamp: new Date()
    });
  }

  // Send notification to users with specific roles
  notifyByRole(schoolId, roles, type, title, message, data = {}) {
    this.io.to(schoolId.toString()).emit('role_notification', {
      roles,
      type,
      title,
      message,
      data,
      timestamp: new Date()
    });
  }

  // Attendance notifications
  notifyAttendanceMarked(schoolId, classId, date) {
    this.notifySchool(schoolId, 'attendance', 'Attendance Marked', 
      `Attendance has been marked for class on ${date}`, { classId, date });
  }

  // Grade notifications
  notifyGradePosted(studentId, subjectName) {
    this.notifyUser(studentId, 'grade', 'New Grade Posted', 
      `Your grade for ${subjectName} has been posted`, { subjectName });
  }

  // Fee notifications
  notifyPaymentReceived(studentId, amount) {
    this.notifyUser(studentId, 'payment', 'Payment Received', 
      `Your payment of ₦${amount.toLocaleString()} has been received`, { amount });
  }

  // Message notifications
  notifyNewMessage(recipientId, senderName, subject) {
    this.notifyUser(recipientId, 'message', 'New Message', 
      `New message from ${senderName}: ${subject}`, { senderName, subject });
  }

  // Exam notifications
  notifyExamScheduled(schoolId, examName, startDate) {
    this.notifySchool(schoolId, 'exam', 'Exam Scheduled', 
      `${examName} has been scheduled for ${startDate}`, { examName, startDate });
  }
}

module.exports = NotificationService;
