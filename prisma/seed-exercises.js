// Uso: node prisma/seed-exercises.js [--reset]
// --reset borra SOLO set_record, workout_session, routine_assignment,
// routine_exercise, routine_day, routine y exercise. Nunca toca users/perfiles/suscripciones.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  const reset = process.argv.includes('--reset');

  if (reset) {
    console.log('Limpieza selectiva (entrenamientos, rutinas, ejercicios)...');
    await prisma.$transaction([
      prisma.set_record.deleteMany(),
      prisma.workout_session.deleteMany(),
      prisma.routine_assignment.deleteMany(),
      prisma.routine_exercise.deleteMany(),
      prisma.routine_day.deleteMany(),
      prisma.routine.deleteMany(),
      prisma.exercise.deleteMany(),
    ]);
  }

  const file = path.join(__dirname, 'data', 'exercises.json');
  const items = JSON.parse(fs.readFileSync(file, 'utf8'));

  let created = 0;
  let updated = 0;
  for (const item of items) {
    const resolvedDifficulty = item.difficulty ?? item.difficulty_level;
    const data = {
      ...item,
      difficulty: resolvedDifficulty,
      difficulty_level: resolvedDifficulty,
    };
    const existing = await prisma.exercise.findFirst({ where: { name: item.name }, select: { id: true } });
    if (existing) {
      await prisma.exercise.update({ where: { id: existing.id }, data });
      updated++;
    } else {
      await prisma.exercise.create({ data });
      created++;
    }
  }
  console.log(`Creados: ${created} | Actualizados: ${updated}`);
  console.log('Total ejercicios en tabla:', await prisma.exercise.count());
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
