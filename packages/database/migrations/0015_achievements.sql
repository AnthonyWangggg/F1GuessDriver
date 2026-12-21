CREATE TABLE achievement_indy(
 dataset_version text NOT NULL,
 driver_id text NOT NULL,
 evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(dataset_version,driver_id),
 FOREIGN KEY(driver_id,dataset_version) REFERENCES driver_stats(driver_id,dataset_version)
);
--> statement-breakpoint
CREATE TABLE achievement_unlocks(
 principal_id uuid NOT NULL REFERENCES identity_principals(id),
 badge text NOT NULL,
 earned timestamptz NOT NULL,
 public_after timestamptz NOT NULL,
 ap integer NOT NULL CHECK(ap>=0),
 seen boolean NOT NULL DEFAULT false,
 PRIMARY KEY(principal_id,badge)
);
--> statement-breakpoint
CREATE TABLE driver_collection(
 principal_id uuid NOT NULL REFERENCES identity_principals(id),
 driver_id text NOT NULL,
 dataset_version text NOT NULL,
 earned timestamptz NOT NULL,
 seen boolean NOT NULL DEFAULT false,
 PRIMARY KEY(principal_id,driver_id),
 FOREIGN KEY(driver_id,dataset_version) REFERENCES driver_stats(driver_id,dataset_version)
);
--> statement-breakpoint
CREATE TABLE achievement_showcase(
 principal_id uuid NOT NULL,
 slot integer NOT NULL CHECK(slot BETWEEN 0 AND 3),
 badge text NOT NULL,
 PRIMARY KEY(principal_id,slot),
 FOREIGN KEY(principal_id,badge) REFERENCES achievement_unlocks(principal_id,badge)
);
CREATE UNIQUE INDEX showcase_badges ON achievement_showcase(principal_id,badge) WHERE slot>0;

