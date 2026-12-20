# Synthetic capture migration check

Run from the repository root as a temporary .mjs file alongside a temporary installation of @electric-sql/pglite@0.6.3. The database exists only in memory. No application connection is used.

~~~js
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role;
create table orders(id uuid primary key, payment_method text default 'Razorpay',total_amount numeric default 10.25, order_status text default 'Pending',payment_status text default 'Pending', shipping_address_snapshot jsonb, updated_at timestamptz);
create table order_items(order_id uuid, quantity int);
create table payments(id uuid default gen_random_uuid(),order_id uuid, gateway text,transaction_id text,amount numeric,currency text,status text,raw_payload jsonb);
insert into orders(id,shipping_address_snapshot) select md5(n::text)::uuid,jsonb_build_object('razorpay_order_id','order_'||n) from generate_series(1,4) n;
insert into payments(order_id,transaction_id,status) values(md5('1')::uuid,'order_1','Pending');
update orders set order_status='Cancelled' where id=md5('3')::uuid;
update orders set payment_status='Refunded' where id=md5('4')::uuid;`);
const sql=readFileSync('supabase/migrations/20261218_razorpay_capture.sql','utf8');
await db.exec(sql); await db.exec(sql);
const run=async(n,id='pay_A',total=10.25)=> (await db.query("select capture_razorpay_payment(md5($1)::uuid,$2,$3,$4) as o",[String(n),'order_'+n,id,total])).rows[0].o;
assert.equal((await run(1)).payment_status,'Paid');
assert.equal(await run(1),null);
await assert.rejects(run(2),/duplicate key/);
assert.equal((await db.query("select payment_status from orders where id=md5('2')::uuid")).rows[0].payment_status,'Pending');
await assert.rejects(run(2,'pay_B',1),/Invalid capture/);
assert.equal((await run(2,'pay_B')).order_status,'Confirmed');
assert.equal(await run(3),null); assert.equal(await run(4),null);
assert.equal((await db.query('select * from payments')).rows.length,2);
await db.exec('set role authenticated');
await assert.rejects(run(1),/permission denied/);
console.log('10 assertions passed');await db.close();
~~~
