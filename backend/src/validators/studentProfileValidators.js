'use strict';
const { z } = require('zod');

const todayInVietnam = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const profileFields = {
  dateOfBirth: z.iso.date().refine(
    (value) => value >= '1000-01-01' && value <= todayInVietnam.format(new Date()),
    'Ngày sinh phải hợp lệ và không ở tương lai',
  ).nullable().optional(),
  placeOfBirth: z.string().trim().max(200).transform((value) => value.normalize('NFC') || null).nullable().optional(),
};

module.exports = { profileFields };
