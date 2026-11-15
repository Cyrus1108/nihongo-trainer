-- 日语训练台的同步：后端的两张表。约定全文在 docs/同步的约定.md，两头（电脑的 server.py、手机 App）都照它做。
--
-- 执行之前：控制台 Authentication 里关掉新用户注册，并确认匿名登录（anonymous sign-ins）是关着的（约定第 14 节）。
-- 这两张表只许经数据接口插入，不许在 SQL 编辑器里直接补行：拉取的游标靠语句超时判断「比它小的序号都提交了」（约定第 6 节）。
--
-- 怎么用：在 Supabase 项目（编号 nsqsucdmgdabnlroidya）的 SQL 编辑器里整份执行一次，或当成一条迁移交给它。
-- 整份在一个事务里，中途出错就什么都不留。表已经在的话会报「已经存在」并整份回滚，不要重复执行。
--
-- 安全全靠登录加行级权限：这个项目的公开密钥谁都拿得到，所以
--   没登录的（anon）什么都读不到、写不进；
--   登录的人只能读自己的行、只能往自己名下插入；
--   谁都不能改、不能删（记录只追加）。
-- 两张表一模一样，只是名字不同：sync_reviews 放作答（reviews.jsonl 的一行），sync_flags 放「这题有问题」（flags.jsonl 的一行）。

begin;

-- ---------- 作答 ----------
create table public.sync_reviews (
  -- 只增不减的序号，拉取时当游标。generated always：客户端不能自己填。被忽略的重复行也会用掉一个号，所以序号有空洞，不能拿来数行数
  seq      bigint generated always as identity primary key,
  -- 属于谁。默认取登录的人；客户端没有这一列的插入权限（见下面的 grant），所以也填不了别人的
  user_id  uuid not null default auth.uid() references auth.users (id),
  -- 去重的键：取整的 t、竖线、题目 id，例如 1794480000000|te-01。和 Core.tidyLog、tools/phone_merge.mjs、server.py 的 /api/merge 同一个
  key      text not null,
  -- 原样的那条记录（电脑上 reviews.jsonl 的一行，已经照 server.py 的 clean_review 收过）
  rec      jsonb not null,
  -- 到达时间（插入那个事务开始的时间，服务器的钟）。拉取时用来判断「比它小的序号都已经看得见了」，见约定的「拉」一节
  arrived  timestamptz not null default now(),
  -- 同一个人同一个键只有一行。插入时带 on_conflict=user_id,key 和 Prefer: resolution=ignore-duplicates，重复的直接忽略
  constraint sync_reviews_one_key unique (user_id, key),
  -- 下面四条挡垃圾：不是对象、太大、键太长太短、键和内容对不上，都整批拒收（PostgREST 回 400，code 23514）
  constraint sync_reviews_rec_object check (jsonb_typeof(rec) = 'object'),
  -- 一条真的记录：题目 id 最多 100 个字、答案最多 200 个字，按每字 4 字节、再算上转义也不到 2 KB。上限放到 4 KB
  constraint sync_reviews_rec_size check (octet_length(rec::text) <= 4096),
  constraint sync_reviews_key_size check (char_length(key) between 3 and 160),
  -- 键必须正好是从 rec 算出来的那个，免得有一行「键对不上内容」，去重就失灵。用 case 保证先看类型再转换（and 不保证先后）
  constraint sync_reviews_key_matches check (
    case when jsonb_typeof(rec -> 't') = 'number' and jsonb_typeof(rec -> 'item') = 'string'
         then key = trunc((rec ->> 't')::numeric)::bigint::text || '|' || (rec ->> 'item')
         else false end)
);
comment on table public.sync_reviews is '日语训练台：作答记录，只追加。约定见仓库 docs/同步的约定.md';

-- 拉取是「自己的行、序号大于游标、按序号排」，这个索引正好对上
create index sync_reviews_pull on public.sync_reviews (user_id, seq);

-- ---------- 「这题有问题」的标记 ----------
create table public.sync_flags (
  seq      bigint generated always as identity primary key,
  user_id  uuid not null default auth.uid() references auth.users (id),
  key      text not null,
  rec      jsonb not null,
  arrived  timestamptz not null default now(),
  constraint sync_flags_one_key unique (user_id, key),
  constraint sync_flags_rec_object check (jsonb_typeof(rec) = 'object'),
  constraint sync_flags_rec_size check (octet_length(rec::text) <= 4096),
  constraint sync_flags_key_size check (char_length(key) between 3 and 160),
  constraint sync_flags_key_matches check (
    case when jsonb_typeof(rec -> 't') = 'number' and jsonb_typeof(rec -> 'item') = 'string'
         then key = trunc((rec ->> 't')::numeric)::bigint::text || '|' || (rec ->> 'item')
         else false end)
);
comment on table public.sync_flags is '日语训练台：「这题有问题」的标记，只追加。约定见仓库 docs/同步的约定.md';
create index sync_flags_pull on public.sync_flags (user_id, seq);

-- ---------- 谁能做什么 ----------
-- 1. 打开行级权限。打开以后没有策略允许的，一行都看不到、写不进。
alter table public.sync_reviews enable row level security;
alter table public.sync_flags enable row level security;

-- 2. 先把权限全部收回。Supabase 会自动把 public 里新建的表授给 anon 和 authenticated（读、写、改、删都有），
--    光加策略收不回这些授权，所以先收回再只给要的。挡的是：没登录的拿着公开密钥读写，以及登录的人改、删、清空表。
revoke all on table public.sync_reviews from public, anon, authenticated;
revoke all on table public.sync_flags from public, anon, authenticated;

-- 3. 登录的人：能读（读到哪些行由下面的策略管）。
--    这个读权限插入也要用：推的时候带冲突目标（on_conflict=user_id,key，也就是 ON CONFLICT (user_id, key) DO NOTHING），要读那两列。
--    以后不能为了「只写不读」把它收回，收回以后推会全部失败。
grant select on table public.sync_reviews to authenticated;
grant select on table public.sync_flags to authenticated;

-- 4. 登录的人：只能插入 key 和 rec 这两列。seq、user_id、arrived 都由数据库自己填，
--    挡的是：往别人名下插（填 user_id）、把到达时间写成过去（会让别的设备的游标越过它）。
grant insert (key, rec) on table public.sync_reviews to authenticated;
grant insert (key, rec) on table public.sync_flags to authenticated;
-- 没有给 update、delete、truncate：谁都改不了、删不了（service_role 和控制台不受这些限制）。

-- 5. 策略：只看得到自己的行。别人的行不报错，只是读不到。
create policy "sync_reviews: 只读自己的" on public.sync_reviews
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "sync_flags: 只读自己的" on public.sync_flags
  for select to authenticated using ((select auth.uid()) = user_id);

-- 6. 策略：插入的行必须属于自己。第 4 条已经让客户端填不了 user_id，这一条是第二道：万一以后授权放宽了，照样插不进别人名下（回 403，code 42501）。
create policy "sync_reviews: 只往自己名下插" on public.sync_reviews
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "sync_flags: 只往自己名下插" on public.sync_flags
  for insert to authenticated with check ((select auth.uid()) = user_id);

-- 不建 update、delete 的策略：没有策略就不许，加上第 2、4 条没授权，两道都挡着。

commit;

-- 执行完核对（只读）：
--   select relname, relrowsecurity from pg_class where relname in ('sync_reviews', 'sync_flags');        -- 两行都是 true
--   select grantee, privilege_type from information_schema.role_table_grants
--     where table_name in ('sync_reviews', 'sync_flags') and grantee in ('anon', 'authenticated');       -- 只有 authenticated 的 SELECT
--   select grantee, column_name, privilege_type from information_schema.column_privileges
--     where table_name in ('sync_reviews', 'sync_flags') and grantee = 'authenticated' and privilege_type = 'INSERT';   -- 只有 key、rec
--   select tablename, policyname, cmd, roles from pg_policies where tablename in ('sync_reviews', 'sync_flags');   -- 四条：两条 SELECT、两条 INSERT
