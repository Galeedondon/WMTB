CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS session (
  sid varchar PRIMARY KEY,
  sess json NOT NULL,
  expire timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expire_idx ON session(expire);
CREATE TABLE IF NOT EXISTS products (
  id integer PRIMARY KEY,
  sku text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('woven', 'knit')),
  price integer NOT NULL CHECK (price > 0),
  image text NOT NULL,
  back_image text NOT NULL,
  description text NOT NULL,
  featured boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS cart_items (
  cart_id uuid NOT NULL,
  product_id integer NOT NULL REFERENCES products(id),
  size text NOT NULL CHECK (size IN ('S', 'M', 'L', 'XL')),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  PRIMARY KEY (cart_id, product_id, size)
);
CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  request_key uuid NOT NULL UNIQUE,
  total integer NOT NULL CHECK (total > 0),
  recipient text NOT NULL,
  address text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS order_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id),
  product_id integer NOT NULL REFERENCES products(id),
  name text NOT NULL,
  size text NOT NULL,
  quantity integer NOT NULL,
  unit_price integer NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  email text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS contact_messages (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reset_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL
);
