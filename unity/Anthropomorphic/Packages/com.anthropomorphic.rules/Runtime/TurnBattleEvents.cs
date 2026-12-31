namespace Anthropomorphic.Rules.TurnBased
{
    /// <summary>Something that happened in a turn-based battle, to show in order. `Who` is the side: 0 or 1.</summary>
    public abstract class BattleEvent
    {
        public abstract string Type { get; }
    }

    public sealed class StartEvent : BattleEvent { public override string Type => "start"; public int First; public string Coin; }

    public sealed class TurnEvent : BattleEvent { public override string Type => "turn"; public int Who; public int Energy; public int Round; }

    public sealed class WeatherEvent : BattleEvent { public override string Type => "weather"; public string Kind; public int Who; public double Amount; public double Hp; public double MaxHp; }

    /// <summary>An attack, ability or rest begins (`Kind`). A rest has no text and no type.</summary>
    public sealed class UseEvent : BattleEvent { public override string Type => "use"; public int Who; public string Kind; public string Name; public string Text; public string AttackType; public string DamageText; }

    public sealed class CoinsEvent : BattleEvent { public override string Type => "coins"; public int Who; public bool[] Coins; }

    public sealed class HitEvent : BattleEvent { public override string Type => "hit"; public int Who; public double Amount; public bool Weakness; public bool Resisted; public double Hp; public double MaxHp; }

    public sealed class HealEvent : BattleEvent { public override string Type => "heal"; public int Who; public double Amount; public double Hp; public double MaxHp; }

    public sealed class EnergyEvent : BattleEvent { public override string Type => "energy"; public int Who; public int Amount; public int Energy; }

    public sealed class BoostEvent : BattleEvent { public override string Type => "boost"; public int Who; public double Amount; }

    public sealed class KoEvent : BattleEvent { public override string Type => "ko"; public int Who; }

    /// <summary>The battle is over. No winner: a draw, when time is up with equal shares of HP left.</summary>
    public sealed class EndEvent : BattleEvent { public override string Type => "end"; public int? Winner; public bool TimeUp; }
}
