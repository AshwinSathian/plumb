CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text NOT NULL);
CREATE TABLE sessions (token_hash text PRIMARY KEY, user_id bigint NOT NULL REFERENCES users, expires_at timestamptz NOT NULL);
CREATE TABLE reset_tokens (token_hash text PRIMARY KEY, user_id bigint NOT NULL REFERENCES users, expires_at timestamptz NOT NULL);
CREATE TABLE parcels (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, owner_id bigint NOT NULL REFERENCES users, reference text NOT NULL, status text NOT NULL DEFAULT 'booked', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (owner_id, reference));
CREATE TABLE proofs (id uuid PRIMARY KEY, parcel_id bigint NOT NULL REFERENCES parcels, name text NOT NULL);

-- The API signs in as depot_api, which owns nothing and cannot change the schema.
CREATE ROLE depot_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, reset_tokens, parcels, proofs TO depot_api;
