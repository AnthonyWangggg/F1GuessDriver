CREATE TABLE career_games (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 principal_id uuid NOT NULL REFERENCES identity_principals(id),
 dataset_version text NOT NULL REFERENCES dataset_versions(version),
 rules_version text NOT NULL DEFAULT 'career-v1' CHECK (rules_version='career-v1'),
 state jsonb NOT NULL CHECK (jsonb_typeof(state)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX career_owner_idx ON career_games(principal_id, created_at DESC);
