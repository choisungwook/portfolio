\set board_id random(1, 4)
INSERT INTO posts (board_id, title) VALUES (:board_id, 'bench');
