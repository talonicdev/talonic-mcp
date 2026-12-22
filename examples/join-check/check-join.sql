-- Does an inner join repeat or drop shipments?
-- Fictional inputs only. One read-only statement for SQLite, PostgreSQL and DuckDB.
-- For an authorized check, replace only the first two inputs with scoped reads.
-- Use stable source references. Resolve what one row means before summing.
WITH
shipments(source_row, code, units) AS (
  VALUES (1, 'A', 10), (2, 'B', 4), (3, '', 20), (4, 'C', 8)
),
updates(source_row, reference, state) AS (
  VALUES (1, 'B', 'Open'), (2, 'A', 'Closed'), (3, 'A', 'Open'), (4, 'D', 'Open')
),
matches AS (
  SELECT s.source_row, s.units, COUNT(u.source_row) AS copies
  FROM shipments AS s
  LEFT JOIN updates AS u
    ON s.code = u.reference AND TRIM(s.code) <> ''
  GROUP BY s.source_row, s.units
)
SELECT
  source_row,
  units,
  copies,
  units * copies AS units_after_join,
  CASE WHEN copies = 0 THEN 'dropped'
       WHEN copies > 1 THEN 'repeated'
       ELSE 'once' END AS effect
FROM matches
ORDER BY source_row;
