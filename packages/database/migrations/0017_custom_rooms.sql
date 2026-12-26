CREATE TABLE custom_rooms (
 code text PRIMARY KEY CHECK(code ~ '^[A-F0-9]{8}$'),
 host_id uuid NOT NULL REFERENCES identity_principals(id),
 dataset_version text NOT NULL REFERENCES dataset_versions(version),
 password_hash text,
 state jsonb NOT NULL CHECK(jsonb_typeof(state)='object'),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX custom_room_host ON custom_rooms(host_id);
--> statement-breakpoint
CREATE INDEX custom_room_expiry ON custom_rooms(expires_at);
--> statement-breakpoint
CREATE TABLE room_templates(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 principal_id uuid NOT NULL REFERENCES identity_principals(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
 dataset_version text NOT NULL REFERENCES dataset_versions(version),
 drivers jsonb NOT NULL CHECK(jsonb_typeof(drivers)='array'),
 UNIQUE(principal_id,name)
);
--> statement-breakpoint
CREATE TABLE room_collections(
 principal_id uuid NOT NULL REFERENCES identity_principals(id),
 driver_id text NOT NULL,
 dataset_version text NOT NULL,
 earned timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(principal_id,driver_id),
 FOREIGN KEY(driver_id,dataset_version) REFERENCES driver_stats(driver_id,dataset_version)
);
