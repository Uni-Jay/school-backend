module.exports = {
  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async up(db, client) {
    
    // Create collections
    await db.createCollection("User");
    await db.createCollection("Timetable");
    await db.createCollection("Subject");
    await db.createCollection("School");
    await db.createCollection("Message");
    await db.createCollection("Grade");
    await db.createCollection("Fee");
    await db.createCollection("Exam");
    await db.createCollection("Event");
    await db.createCollection("Class");
    await db.createCollection("BookBorrow");
    await db.createCollection("Book");
    await db.createCollection("Attendance");
  },


  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async down(db, client) {
    await db.dropCollection("User");
    await db.dropCollection("Timetable");
    await db.dropCollection("Subject");
    await db.dropCollection("School");
    await db.dropCollection("Message");
    await db.dropCollection("Grade");
    await db.dropCollection("Fee");
    await db.dropCollection("Exam");
    await db.dropCollection("Event");
    await db.dropCollection("Class");
    await db.dropCollection("BookBorrow");
    await db.dropCollection("Book");
    await db.dropCollection("Attendance");
  }
};
