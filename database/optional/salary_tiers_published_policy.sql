-- OPTIONAL. NOT run by migrate. Run only after the owner confirms the published Weekly Target Policy is the correct table.
-- Changes future calculations only: paid payouts and the wallet ledger are untouched.
-- A week already 'calculated' but with nothing paid must be calculated again before release.
BEGIN;
UPDATE salary_tiers t SET salary = v.salary
FROM (VALUES
  (1,50000000,35000000),
  (2,90000000,63000000),
  (3,130000000,91000000),
  (4,170000000,119000000),
  (5,210000000,147000000),
  (6,250000000,175000000),
  (7,290000000,203000000),
  (8,340000000,238000000),
  (9,390000000,312000000),
  (10,450000000,360000000),
  (11,510000000,408000000),
  (12,580000000,464000000),
  (13,640000000,512000000),
  (14,700000000,560000000),
  (15,760000000,646000000),
  (16,820000000,697000000),
  (17,890000000,756500000),
  (18,930000000,790500000),
  (19,1000000000,900000000)
) AS v(tier,target,salary)
WHERE t.tier = v.tier AND t.target = v.target;
SELECT tier, target, salary FROM salary_tiers ORDER BY tier;
COMMIT;
