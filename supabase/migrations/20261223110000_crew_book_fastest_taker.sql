-- The dollar book's fastest bike split, closed to anyone racing on either side (Ray, 13 December 2026: "yes, block
-- it in the dollar book too"). A rider in the book could already never back someone to be fastest; whoever took
-- the bet could: the bookie taking it from the book, or a crew-mate taking an offer. They'd settle it by how they
-- rode, or ease off to hand it to the rider they're on. The Hogbucks book refused that from the start
-- (*_hogbucks_bets.sql); now crew_check_bet refuses it for every bet, dollars and Hogbucks alike, and the app
-- grades a fastest leg void when either side is in the field written down at the start, as crew_grade_leg does.
-- No fastest bet had been placed on hosted when this was written, so nothing taken changes.
-- crew_check_bet as *_crew_race_fixes.sql left it, with one check added where the other side is known.
-- Run once over the schema; it can run again safely.

/**
 * Why a bet can't stand, or null when it can (core/crew-race/book.ts checkBet says the same). Every leg is well formed
 * (whole odds from 100 to 5000 either way, an over/under on a whole second); every rider it names is in the book;
 * no rider twice; a fastest bike split goes on its own, never from a rider in the book; nobody is paid by their own
 * slow ride on a line that names them; a bet on yourself goes person to person, never to the book (your own line is
 * yours to set, so the book never takes it on); the bookie is in the crew and Community and not kept apart from the
 * bettor. Priced (placing a bet, not taking an offer someone placed earlier): an over/under is on the rider's board,
 * each leg's odds are the fair price from the current lines (to the nearest 5, as the app rounds), and the bet's odds
 * are its legs' multiplied. Priced, it also gives the bet as it's stored: each leg rebuilt from its checked fields at
 * the database's own price (the one just checked against: the function is stable, so it's one snapshot of the
 * lines), and the bet's odds from those.
 */
create or replace function public.crew_check_bet(p_race uuid, p_legs jsonb, p_odds integer, p_bettor uuid, p_via text, p_counter uuid, p_priced boolean,
                                                 out problem text, out priced_legs jsonb, out priced_odds integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  leg jsonb;
  market text;
  side text;
  r uuid;
  o uuid;
  odds numeric;
  line_s numeric;
  rl record;
  ol record;
  fl record;
  p double precision;
  fair integer;
  named uuid[] := '{}';
  b uuid;
  b_status text;
  other_side uuid;
  n integer;
  dec double precision := 1;
  fair_dec double precision := 1;
  expected numeric;
  slack numeric;
begin
  priced_legs := '[]'::jsonb;
  if p_legs is null or jsonb_typeof(p_legs) is distinct from 'array' or jsonb_array_length(p_legs) not between 1 and 6 then
    problem := 'A bet has one to six legs.';
    return;
  end if;
  n := jsonb_array_length(p_legs);
  select x.bookie, x.bookie_status into b, b_status from public.crew_races x where x.id = p_race;
  if p_via = 'book' then
    if b is null or b_status is distinct from 'accepted' then
      problem := 'This crew has no bookie, so bets go person to person.';
      return;
    end if;
    if p_bettor = b then
      problem := 'The bookie bets person to person.';
      return;
    end if;
    if not public.in_crew((select x.crew_id from public.crew_races x where x.id = p_race), b) or public.is_banned(b) then
      problem := 'This crew has no bookie, so bets go person to person.';
      return;
    end if;
    if public.kept_apart(p_bettor, b) then
      problem := 'The bookie can''t take your bets. Offer it to the crew instead.';
      return;
    end if;
    for leg in select value from jsonb_array_elements(p_legs) loop
      if leg ->> 'rider' = p_bettor::text or leg ->> 'other' = p_bettor::text then
        problem := 'A bet on yourself goes person to person, not to the book.';
        return;
      end if;
    end loop;
    other_side := b;
  elsif p_via = 'offer' then
    other_side := p_counter;
  else
    problem := 'A bet goes to the bookie or to the crew.';
    return;
  end if;

  for leg in select value from jsonb_array_elements(p_legs) loop
    market := leg ->> 'market';
    if market is null or market not in ('ou', 'h2h', 'fastest')
       or coalesce(leg ->> 'rider', '') !~ '^[0-9a-f-]{36}$'
       or jsonb_typeof(leg -> 'odds') is distinct from 'number' then
      problem := 'One of those legs isn''t a bet the book offers.';
      return;
    end if;
    odds := (leg ->> 'odds')::numeric;
    if odds <> trunc(odds) or abs(odds) not between 100 and 5000 then
      problem := 'One of those legs isn''t a bet the book offers.';
      return;
    end if;
    r := (leg ->> 'rider')::uuid;
    o := null;
    side := leg ->> 'side';
    if market = 'ou' then
      if side is null or side not in ('under', 'over') or jsonb_typeof(leg -> 'lineS') is distinct from 'number' then
        problem := 'One of those legs isn''t a bet the book offers.';
        return;
      end if;
      line_s := (leg ->> 'lineS')::numeric;
      if line_s <> trunc(line_s) or line_s not between 60 and 172800 then
        problem := 'One of those legs isn''t a bet the book offers.';
        return;
      end if;
    elsif market = 'h2h' then
      if coalesce(leg ->> 'other', '') !~ '^[0-9a-f-]{36}$' then
        problem := 'One of those legs isn''t a bet the book offers.';
        return;
      end if;
      o := (leg ->> 'other')::uuid;
      if o = r then
        problem := 'A head to head is between two riders.';
        return;
      end if;
    elsif n > 1 then
      problem := 'A fastest bike split bet goes on its own, not in a parlay.';
      return;
    end if;
    select * into rl from public.crew_book_line(p_race, r);
    if rl.center_s is null then
      problem := 'One of those riders isn’t in the book.';
      return;
    end if;
    if o is not null then
      select * into ol from public.crew_book_line(p_race, o);
      if ol.center_s is null then
        problem := 'One of those riders isn’t in the book.';
        return;
      end if;
    end if;
    if r = any (named) or (o is not null and o = any (named)) then
      problem := 'Each leg of a parlay has to be about a different rider.';
      return;
    end if;
    named := named || r;
    if o is not null then
      named := named || o;
    end if;
    -- the bettor, paid by their own slow ride
    if (market = 'ou' and side = 'over' and r = p_bettor) or (market = 'h2h' and o = p_bettor) then
      problem := 'You can’t bet on yourself going slower.';
      return;
    end if;
    -- a rider in the book backing someone else to be fastest wins by riding slowly themselves
    if market = 'fastest' and (select x.center_s from public.crew_book_line(p_race, p_bettor) x) is not null then
      problem := 'You’re in the book yourself, so you can’t bet on who’s fastest.';
      return;
    end if;
    if p_priced then
      if market = 'ou' then
        if mod(line_s, public.crew_line_step(rl.center_s)) <> 0 or abs(line_s - rl.center_s) > greatest(3 * rl.sigma_s, public.crew_line_step(rl.center_s)) then
          problem := 'That line isn''t on the board any more. Look again.';
          return;
        end if;
        p := public.crew_norm_cdf((line_s - rl.center_s) / rl.sigma_s);
        if p < 0.03 or p > 0.97 then
          problem := 'That line isn''t on the board any more. Look again.';
          return;
        end if;
        if side = 'over' then
          p := 1 - p;
        end if;
      elsif market = 'h2h' then
        p := public.crew_norm_cdf((ol.center_s - rl.center_s) / sqrt(rl.sigma_s ^ 2 + ol.sigma_s ^ 2));
        if p < 0.03 or p > 0.97 then
          problem := 'That head to head isn''t on the board any more. Look again.';
          return;
        end if;
      else
        p := public.crew_fastest_chance(p_race, r);
        if p < 0.03 or p > 0.97 then
          problem := 'That rider isn''t on the fastest board any more. Look again.';
          return;
        end if;
      end if;
      -- the app's own price from the same curves, to the rounding step either way; and that price is the one stored
      fair := public.crew_american(p);
      if abs(odds - fair) > 5 then
        problem := 'The odds have moved. Look again.';
        return;
      end if;
      priced_legs := priced_legs || jsonb_build_array(case market
        when 'ou' then jsonb_build_object('market', 'ou', 'rider', r, 'side', side, 'lineS', line_s::integer, 'odds', fair)
        when 'h2h' then jsonb_build_object('market', 'h2h', 'rider', r, 'other', o, 'odds', fair)
        else jsonb_build_object('market', 'fastest', 'rider', r, 'odds', fair) end);
      fair_dec := fair_dec * public.crew_decimal(fair);
    end if;
    dec := dec * public.crew_decimal(odds);
  end loop;

  if p_odds is null or abs(p_odds) < 100 or abs(p_odds) > 100000 then
    problem := 'That pays more than the book takes. Take a leg off.';
    return;
  end if;
  if p_priced then
    expected := case when n = 1 then (p_legs -> 0 ->> 'odds')::numeric
                     when dec >= 2 then round((dec - 1) * 100)
                     else -round(100 / (dec - 1)) end;
    -- a parlay's price is rounded to whole numbers, which can land a point either way
    slack := case when n = 1 then 0 else 1 end;
    if abs(p_odds - expected) > slack then
      problem := 'The bet''s odds don''t match its legs. Look again.';
      return;
    end if;
  end if;

  if other_side is not null then
    if other_side = p_bettor then
      problem := 'You can’t take your own bet.';
      return;
    end if;
    for leg in select value from jsonb_array_elements(p_legs) loop
      if (leg ->> 'rider')::uuid = other_side and (leg ->> 'market' <> 'ou' or leg ->> 'side' = 'under') then
        problem := case when p_via = 'book' then 'That bet names the bookie, so it has to go person to person.'
                    else 'You can’t take a bet you’d win by riding slower.' end;
        return;
      end if;
    end loop;
    -- nor by riding: whoever takes a fastest bet (the bookie, or a crew-mate taking an offer) mustn't be in the book,
    -- or they'd settle it by how they rode, or ease off to hand it to the rider they're on (Ray, 13 December 2026)
    if exists (select 1 from jsonb_array_elements(p_legs) l where l ->> 'market' = 'fastest')
       and (select x.center_s from public.crew_book_line(p_race, other_side) x) is not null then
      problem := case when p_via = 'book' then 'The bookie is in the book, so a bet on who’s fastest goes to the crew.'
                  else 'You’re in the book yourself, so you can’t take a bet on who’s fastest.' end;
      return;
    end if;
  end if;
  if p_priced then
    priced_odds := case when n = 1 then (priced_legs -> 0 ->> 'odds')::integer else public.crew_american_from_decimal(fair_dec) end;
  end if;
  problem := null;
end $$;

revoke execute on function public.crew_check_bet(uuid, jsonb, integer, uuid, text, uuid, boolean) from public, anon, authenticated;
