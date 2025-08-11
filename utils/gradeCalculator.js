// utils/gradeCalculator.js
class gradeCalculator {
  static calculateGrade(score, gradingSystem = 'percentage') {
    switch (gradingSystem) {
      case 'percentage':
        return this.percentageGrade(score);
      case 'letter':
        return this.letterGrade(score);
      case 'points':
        return this.pointsGrade(score);
      default:
        return this.percentageGrade(score);
    }
  }

  static percentageGrade(score) {
    if (score >= 90) return 'A+';
    if (score >= 80) return 'A';
    if (score >= 70) return 'B+';
    if (score >= 65) return 'B';
    if (score >= 60) return 'C+';
    if (score >= 55) return 'C';
    if (score >= 50) return 'D+';
    if (score >= 45) return 'D';
    if (score >= 40) return 'E';
    return 'F';
  }

  static letterGrade(score) {
    if (score >= 90) return 'A';
    if (score >= 80) return 'B';
    if (score >= 70) return 'C';
    if (score >= 60) return 'D';
    return 'F';
  }

  static pointsGrade(score) {
    if (score >= 90) return '4.0';
    if (score >= 85) return '3.7';
    if (score >= 80) return '3.3';
    if (score >= 75) return '3.0';
    if (score >= 70) return '2.7';
    if (score >= 65) return '2.3';
    if (score >= 60) return '2.0';
    if (score >= 55) return '1.7';
    if (score >= 50) return '1.3';
    if (score >= 45) return '1.0';
    return '0.0';
  }

  static calculateGPA(grades) {
    if (!grades || grades.length === 0) return 0;
    
    const totalPoints = grades.reduce((sum, grade) => {
      const points = parseFloat(grade.replace(/[^0-9.]/g, '')) || 0;
      return sum + points;
    }, 0);
    
    return (totalPoints / grades.length).toFixed(2);
  }

  static getGradeColor(grade) {
    const gradeColors = {
      'A+': '#4CAF50', 'A': '#4CAF50',
      'B+': '#8BC34A', 'B': '#8BC34A',
      'C+': '#CDDC39', 'C': '#CDDC39',
      'D+': '#FF9800', 'D': '#FF9800',
      'E': '#F44336', 'F': '#F44336'
    };
    return gradeColors[grade] || '#9E9E9E';
  }
}

module.exports = gradeCalculator;
