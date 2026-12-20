-- Keep the supplied timestamp. Allow small device clock differences for
-- caffeine and energy logs without replacing unrelated validation rules.
do $migration$
declare
  definition text := pg_get_functiondef('public.valid_record(text,jsonb)'::regprocedure);
  previous text := 'at_time<=now()+interval ''1 minute''';
  revised text := 'at_time<=now()+interval ''5 minutes''';
begin
  if strpos(definition, previous) > 0 then
    execute replace(definition, previous, revised);
  elsif strpos(definition, revised) = 0 then
    raise exception 'Unexpected valid_record definition. Check 001_caffeine.sql.';
  end if;
end;
$migration$;
