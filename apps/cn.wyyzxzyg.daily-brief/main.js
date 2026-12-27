'use strict';

function trimExcerpt(value, max) {
  var plain = String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return plain.length > max ? plain.slice(0, max - 1) + '…' : plain;
}

function formatDate(value) {
  var date = new Date(value);
  if (!value || isNaN(date.getTime())) return '最近';
  var diff = Date.now() - date.getTime();
  if (diff >= 0 && diff < 3600000) return Math.max(1, Math.floor(diff / 60000)) + ' 分钟前';
  if (diff >= 0 && diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  return (date.getMonth() + 1) + '月' + date.getDate() + '日';
}

module.exports = {
  cacheKey: 'latestBrief',
  trimExcerpt: trimExcerpt,
  formatDate: formatDate,
  setNodeText: function (node, value) { if (node) node.textContent = value; }
};
