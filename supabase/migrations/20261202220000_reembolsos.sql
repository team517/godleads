-- Reembolsos (02-12-2026): si se devuelve en Stripe el pago de un pack, se quitan los créditos o las
-- monedas de esa compra (en proporción a lo devuelto), sin dejar el saldo por debajo de 0 y sin quitar
-- dos veces (cada compra apunta cuánto se le ha quitado ya). Lo llama el webhook firmado (charge.refunded).
alter table public.credit_purchases add column if not exists refunded_credits integer not null default 0;
alter table public.credit_purchases add column if not exists refunded_at timestamptz;
alter table public.coin_purchases add column if not exists refunded_coins integer not null default 0;
alter table public.coin_purchases add column if not exists refunded_at timestamptz;

create or replace function public.revert_purchase_refund(p_session text, p_refunded integer, p_total integer)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c credit_purchases%rowtype; m coin_purchases%rowtype;
  v_frac numeric; v_target integer; v_delta integer; v_out jsonb := '{}'::jsonb;
begin
  if p_total is null or p_total <= 0 or p_refunded is null or p_refunded <= 0 then return v_out; end if;
  v_frac := least(1, p_refunded::numeric / p_total);

  select * into c from credit_purchases where stripe_session_id = p_session for update;
  if found then
    v_target := case when v_frac >= 1 then c.credits else floor(c.credits * v_frac)::integer end;
    v_delta := greatest(0, v_target - c.refunded_credits);
    if v_delta > 0 then
      if c.user_id is not null and c.credited_at is not null then
        update profiles set lead_credits = greatest(0, coalesce(lead_credits, 0) - v_delta) where user_id = c.user_id;
      end if;
      -- Si aún no se había sumado (pagó sin cuenta enlazada), se marca para que nadie la reclame después.
      update credit_purchases set refunded_credits = v_target, refunded_at = now(),
        credited_at = coalesce(credited_at, case when user_id is null then now() end)
       where id = c.id;
    end if;
    v_out := v_out || jsonb_build_object('credits_removed', v_delta);
  end if;

  select * into m from coin_purchases where stripe_session_id = p_session for update;
  if found then
    v_target := case when v_frac >= 1 then m.coins else floor(m.coins * v_frac)::integer end;
    v_delta := greatest(0, v_target - m.refunded_coins);
    if v_delta > 0 then
      if m.user_id is not null and m.credited_at is not null then
        update profiles set coins = greatest(0, coalesce(coins, 0) - v_delta) where user_id = m.user_id;
      end if;
      update coin_purchases set refunded_coins = v_target, refunded_at = now(),
        credited_at = coalesce(credited_at, case when user_id is null then now() end)
       where id = m.id;
    end if;
    v_out := v_out || jsonb_build_object('coins_removed', v_delta);
  end if;
  return v_out;
end;
$$;
revoke all on function public.revert_purchase_refund(text, integer, integer) from public, anon, authenticated;
grant execute on function public.revert_purchase_refund(text, integer, integer) to service_role;

-- El reembolso que ya hubo (pack Starter de prueba de hoy, 30 $ devueltos entero): se aplica ya.
select public.revert_purchase_refund('cs_live_a0RfwV1ldTzetYhl7MaVzTcBcQebb3Lp8Ws4VYc7uUxuoyWzAMFBPWSUbQ', 3000, 3000) as aplicado;
