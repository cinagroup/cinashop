// Optional owner installation. Runtime gets schema USAGE and table SELECT, INSERT only.
// The receipt survives the independent operational-log retention policy.
export const ADMIN_CITY_DELIVERY_REMOVAL_SQL = `
CREATE SCHEMA cinashop_city_archive;
REVOKE ALL ON SCHEMA cinashop_city_archive FROM PUBLIC;
CREATE TABLE cinashop_city_archive.removal (
  delivery_id integer NOT NULL REFERENCES public.store_delivery_order(id) ON DELETE RESTRICT,
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  request_id uuid NOT NULL UNIQUE,
  actor integer NOT NULL CHECK (actor > 0),
  revision text NOT NULL CHECK (revision ~ '^[0-9a-f]{64}$'),
  removed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(delivery_id, digest)
);
REVOKE ALL ON cinashop_city_archive.removal FROM PUBLIC;
`;
