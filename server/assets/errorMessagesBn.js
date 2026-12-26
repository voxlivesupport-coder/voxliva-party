'use strict';
// Bengali messages for upload / asset error codes. Unknown codes fall back to a generic message (never silent).
const BN = {
  too_large: 'ফাইলটি অনেক বড়। সীমার মধ্যে ছোট ফাইল আপলোড করুন।',
  empty_upload: 'ফাইলটি খালি। সঠিক ফাইল বেছে নিন।',
  not_svg: 'এটি বৈধ SVG ফাইল নয়।',
  malformed_xml: 'SVG ফাইলের XML নষ্ট। আবার এক্সপোর্ট করুন।',
  doctype_not_allowed: 'ফাইলে বিপজ্জনক DOCTYPE আছে। Inkscape-এ "Plain SVG" হিসেবে সেভ করুন।',
  processing_instruction: 'ফাইলে অনুমোদিত নয় এমন নির্দেশনা আছে। Plain SVG হিসেবে সেভ করুন।',
  forbidden_script: 'ফাইলে স্ক্রিপ্ট আছে — নিরাপত্তার কারণে বাতিল।',
  forbidden_url: 'ফাইলে বাইরের লিংক আছে — নিরাপত্তার কারণে বাতিল।',
  forbidden_css: 'ফাইলের CSS-এ অনুমোদিত নয় এমন অংশ আছে।',
  bad_viewbox: 'SVG-এর viewBox ঠিক নেই।',
  too_complex: 'SVG অতিরিক্ত জটিল। উপাদান কমিয়ে আবার চেষ্টা করুন।',
  bad_extension: 'ফাইলের এক্সটেনশন সমর্থিত নয়।',
  bad_type: 'ফাইলের ধরন সমর্থিত নয়।',
  svga_bad_magic: 'এটি বৈধ SVGA ফাইল নয় (হেডার ভুল)।',
  svga_bad_zlib: 'SVGA ফাইলের সংকুচিত ডেটা নষ্ট।',
  svga_bad_structure: 'SVGA ফাইলের কাঠামো সঠিক নয়।',
  svga_too_big_inflated: 'SVGA ফাইল খুলে অতিরিক্ত বড় হয়ে যায়।',
  frame_not_square: 'ফ্রেম বর্গাকার (১:১) হতে হবে।',
  invalid_price: 'ডায়মন্ডের দাম সঠিক নয়।',
  invalid_name: 'নাম সঠিক নয়।',
  insufficient_balance: 'যথেষ্ট ডায়মন্ড নেই।',
  already_owned: 'এই ফ্রেম ইতিমধ্যে আপনার আছে।',
  not_found: 'খুঁজে পাওয়া যায়নি।',
  builtin_protected: 'বিল্ট-ইন ফ্রেম পরিবর্তন/মুছা যাবে না (নিষ্ক্রিয় করা যাবে)।'
};
const messageBn = (code) => BN[code] || 'অপ্রত্যাশিত ত্রুটি হয়েছে। আবার চেষ্টা করুন।';
module.exports = { messageBn, BN };
