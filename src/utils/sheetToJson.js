function sheetToJson(rows) {
  if (!rows || rows.length === 0) {
    return [];
  }

  const headers = rows[0];

  return rows.slice(1).map((row) => {
    const record = {};

    headers.forEach((header, index) => {
      record[header] = row[index] ?? null;
    });

    return record;
  });
}

module.exports = {
  sheetToJson,
};
