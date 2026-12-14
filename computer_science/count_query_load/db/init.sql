CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

CREATE TABLE posts (
  id bigserial PRIMARY KEY,
  board_id int NOT NULL,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 게시판 4개에 50만 건씩, 총 200만 건
INSERT INTO posts (board_id, title)
SELECT (i % 4) + 1, 'post-' || i
FROM generate_series(1, 2000000) AS i;

CREATE INDEX idx_posts_board_id ON posts (board_id);

-- 시나리오 3의 카운터 테이블. 글이 추가·삭제될 때 trigger가 갱신한다
CREATE TABLE board_post_counts (
  board_id int PRIMARY KEY,
  post_count bigint NOT NULL
);

INSERT INTO board_post_counts (board_id, post_count)
SELECT board_id, count(*) FROM posts GROUP BY board_id;

CREATE FUNCTION sync_board_post_count() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE board_post_counts SET post_count = post_count + 1 WHERE board_id = NEW.board_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE board_post_counts SET post_count = post_count - 1 WHERE board_id = OLD.board_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_board_post_count
AFTER INSERT OR DELETE ON posts
FOR EACH ROW EXECUTE FUNCTION sync_board_post_count();

VACUUM ANALYZE posts;
VACUUM ANALYZE board_post_counts;
