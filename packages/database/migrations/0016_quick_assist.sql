ALTER TABLE game_sessions ADD COLUMN quick_assist jsonb;
ALTER TABLE game_sessions DROP CONSTRAINT game_attempts_check;
ALTER TABLE game_sessions ADD CONSTRAINT game_attempts_check CHECK (attempts_used BETWEEN 0 AND max_attempts AND ((mode_contract='legacy' AND quick_assist IS NULL AND principal_id IS NULL AND ((difficulty IN ('beginner','normal') AND max_attempts=8) OR (difficulty='historical' AND max_attempts=10))) OR (mode_contract='quick-v2' AND principal_id IS NOT NULL AND rules_version='v3' AND ((quick_assist IS NULL AND max_attempts=8) OR (quick_assist IS NOT NULL AND max_attempts=CASE difficulty WHEN 'beginner' THEN 8 WHEN 'normal' THEN 10 ELSE 12 END)))) AND revision>0);
ALTER TABLE game_guesses DROP CONSTRAINT guess_attempt_check;
ALTER TABLE game_guesses ADD CONSTRAINT guess_attempt_check CHECK (attempt_number BETWEEN 1 AND 12);
