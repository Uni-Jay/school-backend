// utils/emailTemplates.js
class EmailTemplates {
  static welcomeEmail(user, tempPassword) {
    return {
      subject: 'Welcome to School Management System',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #2196F3;">Welcome to School Management System</h2>
          <p>Hello ${user.firstName} ${user.lastName},</p>
          <p>Your account has been created successfully. Here are your login credentials:</p>
          <div style="background-color: #f5f5f5; padding: 15px; border-radius: 5px; margin: 20px 0;">
            <p><strong>Email:</strong> ${user.email}</p>
            <p><strong>Temporary Password:</strong> ${tempPassword}</p>
          </div>
          <p style="color: #FF5722;"><strong>Important:</strong> Please change your password after your first login.</p>
          <p>Best regards,<br>School Management Team</p>
        </div>
      `
    };
  }

  static passwordResetEmail(user, resetUrl) {
    return {
      subject: 'Password Reset Request',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #2196F3;">Password Reset Request</h2>
          <p>Hello ${user.firstName} ${user.lastName},</p>
          <p>You requested a password reset. Click the button below to reset your password:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${resetUrl}" style="background-color: #2196F3; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px;">Reset Password</a>
          </div>
          <p>This link will expire in 10 minutes.</p>
          <p>If you didn't request this, please ignore this email.</p>
          <p>Best regards,<br>School Management Team</p>
        </div>
      `
    };
  }

  static feeReminderEmail(student, fee) {
    return {
      subject: 'Fee Payment Reminder',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #FF9800;">Fee Payment Reminder</h2>
          <p>Dear ${student.firstName} ${student.lastName},</p>
          <p>This is a reminder that your fee payment is due.</p>
          <div style="background-color: #f5f5f5; padding: 15px; border-radius: 5px; margin: 20px 0;">
            <p><strong>Total Amount:</strong> ₦${fee.totalAmount.toLocaleString()}</p>
            <p><strong>Amount Paid:</strong> ₦${fee.amountPaid.toLocaleString()}</p>
            <p><strong>Balance:</strong> ₦${fee.balance.toLocaleString()}</p>
            <p><strong>Due Date:</strong> ${new Date(fee.dueDate).toLocaleDateString()}</p>
          </div>
          <p>Please make payment as soon as possible to avoid any inconvenience.</p>
          <p>Best regards,<br>School Management Team</p>
        </div>
      `
    };
  }
}

module.exports = EmailTemplates;
