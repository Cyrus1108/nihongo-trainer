-- 发布内容给安卓 App 用的桶和表（docs/同步的约定.md 第 15 节）。在 schema.sql 之后执行，同一个项目 nsqsucdmgdabnlroidya。
-- 规矩和 sync_reviews 一样：登录的人只能读、只能新放；谁都不能改、不能删。没登录的什么都碰不到。
-- 桶里的文件按内容的 sha256 存（blobs/<sha256>），同一个名字永远是同一份内容，所以不需要改。

-- 1. 私有的桶。file_size_limit 和 server.py 的 CONTENT_FILE_MAX 一样（10MB）
insert into storage.buckets (id, name, public, file_size_limit)
values ('content', 'content', false, 10485760)
on conflict (id) do nothing;

-- 2. 桶的权限：登录的人能读 content 桶里的、能往 content/blobs/ 底下新放。没有 update、delete 的策略：上传不带 x-upsert，同名的回 409，不会覆盖
create policy content_blobs_read on storage.objects
  for select to authenticated
  using (bucket_id = 'content');
create policy content_blobs_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'content' and (storage.foldername(name))[1] = 'blobs');

-- 3. 发布记录：每发布一次插一行
create table public.content_releases (
  seq bigint generated always as identity primary key,      -- 第几版，App 拿它比新旧
  user_id uuid not null default auth.uid(),                  -- 谁发的，客户端没有这一列的插入权限
  manifest jsonb not null,                                   -- {"files": {"路径": {"sha256": "...", "size": 字节数}, ...}}
  min_shell integer not null default 1,                      -- 要求的安卓壳最低版本（android/shell_version.txt）
  published timestamptz not null default now(),              -- 发布时间（服务器的钟）
  constraint content_releases_manifest_object check (jsonb_typeof(manifest) = 'object' and jsonb_typeof(manifest -> 'files') = 'object'),
  constraint content_releases_manifest_size check (octet_length(manifest::text) <= 262144),
  constraint content_releases_min_shell check (min_shell between 1 and 1000000)
);

alter table public.content_releases enable row level security;
revoke all on public.content_releases from public, anon, authenticated;
grant select on public.content_releases to authenticated;
grant insert (manifest, min_shell) on public.content_releases to authenticated;

create policy content_releases_read on public.content_releases
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy content_releases_insert on public.content_releases
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- 核对（建完以后跑，四条都应当和注释一样）：
-- select id, public, file_size_limit from storage.buckets where id = 'content';                         -- content | false | 10485760
-- select policyname, cmd from pg_policies where schemaname = 'storage' and policyname like 'content_%';   -- 只有 SELECT、INSERT 两条
-- select policyname, cmd from pg_policies where tablename = 'content_releases';                         -- 只有 SELECT、INSERT 两条
-- select privilege_type from information_schema.role_table_grants where table_name = 'content_releases' and grantee in ('anon', 'authenticated');  -- 只有 authenticated 的 SELECT（INSERT 是列级的，在 column_privileges 里）
