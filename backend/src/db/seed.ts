import bcrypt from 'bcryptjs';
import { type DbClient } from './database';

export async function seedDatabase(db: DbClient): Promise<void> {
  const existingAdmin = await db.get<{ id: number }>(
    'SELECT id FROM users WHERE email = ?',
    'admin@smartattend.edu'
  );
  if (existingAdmin) {
    return;
  }

  const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 10);
  const adminHash = bcrypt.hashSync('Admin@123', saltRounds);
  const teacherHash = bcrypt.hashSync('Teacher@123', saltRounds);
  const parentHash = bcrypt.hashSync('Parent@123', saltRounds);

  await db.transaction(async (tx) => {
    // 1. Admin user
    await tx.run(
      'INSERT INTO users (email, password_hash, role, full_name, phone) VALUES (?, ?, ?, ?, ?)',
      'admin@smartattend.edu',
      adminHash,
      'admin',
      'Dr. Rajesh Sharma',
      '+919800000001'
    );

    // 2. Teachers
    const t1User = await tx.run(
      'INSERT INTO users (email, password_hash, role, full_name, phone) VALUES (?, ?, ?, ?, ?) RETURNING id',
      'anita.desai@smartattend.edu',
      teacherHash,
      'teacher',
      'Prof. Anita Desai',
      '+919800000011'
    );
    const t2User = await tx.run(
      'INSERT INTO users (email, password_hash, role, full_name, phone) VALUES (?, ?, ?, ?, ?) RETURNING id',
      'vikram.patel@smartattend.edu',
      teacherHash,
      'teacher',
      'Prof. Vikram Patel',
      '+919800000012'
    );

    const t1 = await tx.run(
      'INSERT INTO teachers (user_id, employee_code, department) VALUES (?, ?, ?) RETURNING id',
      Number(t1User.lastInsertRowid),
      'TCH-101',
      'Computer Science'
    );
    const t2 = await tx.run(
      'INSERT INTO teachers (user_id, employee_code, department) VALUES (?, ?, ?) RETURNING id',
      Number(t2User.lastInsertRowid),
      'TCH-102',
      'Mathematics'
    );

    // 3. Parents
    const p1User = await tx.run(
      'INSERT INTO users (email, password_hash, role, full_name, phone) VALUES (?, ?, ?, ?, ?) RETURNING id',
      'parent.verma@smartattend.edu',
      parentHash,
      'parent',
      'Suresh Verma',
      '+919811111101'
    );
    const p2User = await tx.run(
      'INSERT INTO users (email, password_hash, role, full_name, phone) VALUES (?, ?, ?, ?, ?) RETURNING id',
      'parent.iyer@smartattend.edu',
      parentHash,
      'parent',
      'Meera Iyer',
      '+919811111102'
    );

    const p1 = await tx.run(
      'INSERT INTO parents (user_id, whatsapp_number, relationship) VALUES (?, ?, ?) RETURNING id',
      Number(p1User.lastInsertRowid),
      '+919811111101',
      'Father'
    );
    const p2 = await tx.run(
      'INSERT INTO parents (user_id, whatsapp_number, relationship) VALUES (?, ?, ?) RETURNING id',
      Number(p2User.lastInsertRowid),
      '+919811111102',
      'Mother'
    );

    // 4. Classes
    const c1 = await tx.run(
      'INSERT INTO classes (name, section, academic_year) VALUES (?, ?, ?) RETURNING id',
      'B.Sc CS Year 2',
      'A',
      '2026-2027'
    );
    const c2 = await tx.run(
      'INSERT INTO classes (name, section, academic_year) VALUES (?, ?, ?) RETURNING id',
      'B.Sc CS Year 1',
      'B',
      '2026-2027'
    );

    // 5. Students
    const s1 = await tx.run(
      'INSERT INTO students (roll_number, full_name, class_id, parent_id) VALUES (?, ?, ?, ?) RETURNING id',
      'CS201',
      'Aarav Verma',
      Number(c1.lastInsertRowid),
      Number(p1.lastInsertRowid)
    );
    const s2 = await tx.run(
      'INSERT INTO students (roll_number, full_name, class_id, parent_id) VALUES (?, ?, ?, ?) RETURNING id',
      'CS202',
      'Diya Iyer',
      Number(c1.lastInsertRowid),
      Number(p2.lastInsertRowid)
    );
    await tx.run(
      'INSERT INTO students (roll_number, full_name, class_id, parent_id) VALUES (?, ?, ?, ?)',
      'CS203',
      'Rohan Kulkarni',
      Number(c1.lastInsertRowid),
      Number(p1.lastInsertRowid)
    );
    await tx.run(
      'INSERT INTO students (roll_number, full_name, class_id, parent_id) VALUES (?, ?, ?, ?)',
      'CS101',
      'Sneha Nair',
      Number(c2.lastInsertRowid),
      Number(p2.lastInsertRowid)
    );

    // 6. Subjects
    const sub1 = await tx.run(
      'INSERT INTO subjects (code, name) VALUES (?, ?) RETURNING id',
      'CS201',
      'Data Structures'
    );
    const sub2 = await tx.run(
      'INSERT INTO subjects (code, name) VALUES (?, ?) RETURNING id',
      'MA201',
      'Discrete Mathematics'
    );

    // 7. Teacher Assignments
    const a1 = await tx.run(
      'INSERT INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?) RETURNING id',
      Number(t1.lastInsertRowid),
      Number(c1.lastInsertRowid),
      Number(sub1.lastInsertRowid)
    );
    const a2 = await tx.run(
      'INSERT INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?) RETURNING id',
      Number(t2.lastInsertRowid),
      Number(c1.lastInsertRowid),
      Number(sub2.lastInsertRowid)
    );

    // 8. Lectures
    const todayDow = new Date().getDay();
    const l1 = await tx.run(
      'INSERT INTO lectures (assignment_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?) RETURNING id',
      Number(a1.lastInsertRowid),
      todayDow,
      '09:00',
      '10:00',
      'Room 301'
    );
    await tx.run(
      'INSERT INTO lectures (assignment_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?)',
      Number(a1.lastInsertRowid),
      (todayDow + 1) % 7,
      '11:00',
      '12:00',
      'Room 301'
    );
    await tx.run(
      'INSERT INTO lectures (assignment_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?)',
      Number(a2.lastInsertRowid),
      todayDow,
      '10:15',
      '11:15',
      'Room 204'
    );

    // 9. Sample Attendance Session + Records
    const todayStr = new Date().toISOString().slice(0, 10);
    const sess = await tx.run(
      `INSERT INTO attendance_sessions
        (lecture_id, teacher_id, class_id, subject_id, session_date, status, total_students, present_count, absent_count)
       VALUES (?, ?, ?, ?, ?, 'submitted', 2, 1, 1) RETURNING id`,
      Number(l1.lastInsertRowid),
      Number(t1.lastInsertRowid),
      Number(c1.lastInsertRowid),
      Number(sub1.lastInsertRowid),
      todayStr
    );
    await tx.run(
      'INSERT INTO attendance_records (session_id, student_id, status) VALUES (?, ?, ?)',
      Number(sess.lastInsertRowid),
      Number(s1.lastInsertRowid),
      'present'
    );
    await tx.run(
      'INSERT INTO attendance_records (session_id, student_id, status) VALUES (?, ?, ?)',
      Number(sess.lastInsertRowid),
      Number(s2.lastInsertRowid),
      'absent'
    );
  });
}
