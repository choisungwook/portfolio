-- MySQL USE INDEX 핸즈온 시드 데이터
-- orders 200만 행. 행 하나가 약 300바이트라 clustered index(PRIMARY)는 buffer pool(256MB)보다 크다.

USE shop;

CREATE TABLE digits (d INT PRIMARY KEY);
INSERT INTO digits VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9);

CREATE TABLE orders (
  id          BIGINT       NOT NULL AUTO_INCREMENT,
  customer_id INT          NOT NULL,
  status      VARCHAR(20)  NOT NULL,
  amount      INT          NOT NULL,
  created_at  DATETIME     NOT NULL,
  memo        VARCHAR(255) NOT NULL,
  PRIMARY KEY (id)
) ENGINE = InnoDB;

-- id는 1부터 2,000,000까지, created_at은 2026-01-01부터 15초 간격으로 증가한다.
-- status는 대부분 paid이고, refund_requested는 마지막 2만 행(id > 1,980,000) 안에만 20행에 1행꼴로 있다.
INSERT INTO orders (id, customer_id, status, amount, created_at, memo)
SELECT
  n,
  (n * 7919) % 100000 + 1,
  CASE
    WHEN n > 1980000 AND n % 20 = 0 THEN 'refund_requested'
    WHEN n % 10 = 1 THEN 'cancelled'
    WHEN n % 10 = 2 THEN 'shipped'
    ELSE 'paid'
  END,
  1000 + (n * 37) % 90000,
  TIMESTAMPADD(SECOND, n * 15, '2026-01-01 00:00:00'),
  RPAD(CONCAT('memo-', n), 220, 'x')
FROM (
  SELECT 1 + a.d + b.d * 10 + c.d * 100 + e.d * 1000 + f.d * 10000 + g.d * 100000 + h.d * 1000000 AS n
  FROM digits a, digits b, digits c, digits e, digits f, digits g, (SELECT 0 AS d UNION ALL SELECT 1) h
) seq
ORDER BY n;

CREATE INDEX idx_customer ON orders (customer_id);
CREATE INDEX idx_status ON orders (status);
CREATE INDEX idx_created_at ON orders (created_at);
CREATE INDEX idx_status_created ON orders (status, created_at);

ANALYZE TABLE orders;

CREATE TABLE seed_done (done_at DATETIME NOT NULL);
INSERT INTO seed_done VALUES (NOW());
