'use strict';
class ValidationError extends Error { constructor(field, msg) { super(msg); this.code = 'validation_error'; this.field = field; this.status = 400; } }

const str = (v) => (typeof v === 'string' ? v.trim() : '');
function username(v) {
  const s = str(v).toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(s)) throw new ValidationError('username', 'Username must be 3-20 chars: a-z, 0-9, _');
  return s;
}
function password(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 128) throw new ValidationError('password', 'Password must be 8-128 characters');
  return v;
}
function mobile(v) {
  const s = str(v).replace(/[\s-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(s)) throw new ValidationError('mobile', 'Mobile must be E.164 format, e.g. +8801XXXXXXXXX');
  return s;
}
function displayName(v) {
  const s = str(v).replace(/[\u0000-\u001f<>]/g, '');
  if (s.length < 1 || s.length > 30) throw new ValidationError('displayName', 'Display name must be 1-30 characters');
  return s;
}
function country(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = str(v).toUpperCase();
  if (!/^[A-Z]{2}$/.test(s)) throw new ValidationError('country', 'Country must be a 2-letter code');
  return s;
}
function birthday(v, { minAge = 13, now = Date.now() } = {}) {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ValidationError('birthday', 'Birthday must be YYYY-MM-DD');
  const d = new Date(s + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s || d.getUTCFullYear() < 1900) throw new ValidationError('birthday', 'Invalid birthday');
  const n = new Date(now);
  if (d.getTime() > n.getTime()) throw new ValidationError('birthday', 'Birthday cannot be in the future');
  let age = n.getUTCFullYear() - d.getUTCFullYear();
  const md = n.getUTCMonth() - d.getUTCMonth();
  if (md < 0 || (md === 0 && n.getUTCDate() < d.getUTCDate())) age--;
  if (age < minAge) throw new ValidationError('birthday', `You must be at least ${minAge} to use VoxLiva`);
  return s;
}
function gender(v) {
  const s = str(v).toLowerCase();
  if (s !== 'male' && s !== 'female') throw new ValidationError('gender', 'Gender must be male or female');
  return s;
}
function otpCode(v) {
  const s = str(String(v == null ? '' : v));
  if (!/^\d{6}$/.test(s)) throw new ValidationError('code', 'Code must be 6 digits');
  return s;
}
module.exports = { ValidationError, username, password, mobile, displayName, country, birthday, gender, otpCode };
