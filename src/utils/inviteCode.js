const prisma = require('../config/prisma');

const INVITE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

const generateInviteCode = () => {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += INVITE_CHARS[Math.floor(Math.random() * INVITE_CHARS.length)];
  }
  return `COACH-${code}`;
};

/**
 * Normaliza un código de invitación ingresado por el usuario:
 * - Limpia espacios y guiones
 * - Convierte a mayúsculas
 * - Genera candidatos compatibles con COACH-XXXX, COACHXXXX y XXXX
 */
const normalizeInviteCode = (raw) => {
  const compact = String(raw ?? '')
    .replace(/[\s-]+/g, '')
    .toUpperCase();

  if (!compact) {
    return { compact: '', canonical: '', suffix: '', candidates: [] };
  }

  let suffix = compact;
  let canonical = `COACH-${compact}`;

  if (compact.startsWith('COACH') && compact.length > 5) {
    suffix = compact.slice(5);
    canonical = `COACH-${suffix}`;
  }

  const candidates = Array.from(
    new Set([canonical, compact, `COACH${suffix}`, suffix].filter(Boolean))
  );

  return { compact, canonical, suffix, candidates };
};

/**
 * Busca un trainer_profile haciendo match flexible contra invite_code
 * (acepta COACH-7K2P, coach7k2p, coach 7k2p, 7k2p, etc.)
 */
const findTrainerByFlexibleInviteCode = async (rawCode) => {
  const { compact, suffix, candidates } = normalizeInviteCode(rawCode);
  if (!candidates.length) return null;

  const directMatch = await prisma.trainer_profile.findFirst({
    where: {
      OR: candidates.map((code) => ({
        invite_code: { equals: code, mode: 'insensitive' },
      })),
    },
    include: {
      users: {
        select: {
          id: true,
          first_name: true,
          last_name: true,
          profile_status: true,
        },
      },
    },
  });

  if (directMatch) return directMatch;

  // Respaldo por si existe un invite_code legado con guiones/espacios en formato distinto
  const allProfiles = await prisma.trainer_profile.findMany({
    where: { invite_code: { not: null } },
    include: {
      users: {
        select: {
          id: true,
          first_name: true,
          last_name: true,
          profile_status: true,
        },
      },
    },
  });

  return (
    allProfiles.find((profile) => {
      const normalizedStored = normalizeInviteCode(profile.invite_code);
      return (
        normalizedStored.compact === compact ||
        normalizedStored.suffix === suffix ||
        normalizedStored.compact === `COACH${suffix}`
      );
    }) || null
  );
};

/**
 * Garantiza que un trainer_profile tenga un invite_code único asignado.
 */
const ensureTrainerInviteCode = async (trainerProfile) => {
  if (!trainerProfile) return null;
  if (trainerProfile.invite_code) return trainerProfile.invite_code;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    try {
      const updated = await prisma.trainer_profile.update({
        where: { id: trainerProfile.id },
        data: { invite_code: code },
        select: { invite_code: true },
      });
      return updated.invite_code;
    } catch (err) {
      const target = err.meta && err.meta.target;
      const isCodeCollision =
        err.code === 'P2002' &&
        String(Array.isArray(target) ? target.join(',') : target).includes('invite_code');
      if (!isCodeCollision) throw err;
    }
  }

  return null;
};

/**
 * Asigna invite_code a cualquier trainer_profile existente que aún tenga invite_code = null.
 */
const backfillMissingInviteCodes = async () => {
  const missing = await prisma.trainer_profile.findMany({
    where: { invite_code: null },
    select: { id: true, invite_code: true },
  });

  let updatedCount = 0;
  for (const profile of missing) {
    const code = await ensureTrainerInviteCode(profile);
    if (code) updatedCount += 1;
  }
  return updatedCount;
};

module.exports = {
  generateInviteCode,
  normalizeInviteCode,
  findTrainerByFlexibleInviteCode,
  ensureTrainerInviteCode,
  backfillMissingInviteCodes,
};
