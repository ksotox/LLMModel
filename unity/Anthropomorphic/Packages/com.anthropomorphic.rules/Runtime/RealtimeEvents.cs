namespace Anthropomorphic.Rules.RealTime
{
    /// <summary>Something that happened in this step of a real-time battle, to show and hear. `Side`: 0 or 1.</summary>
    public abstract class RealtimeEvent
    {
        public abstract string Type { get; }
    }

    /// <summary>An event that only says who: a jump, a dodge, a miss…</summary>
    public abstract class SideEvent : RealtimeEvent { public int Side; }

    public sealed class JumpEvent : SideEvent { public override string Type => "jump"; }

    public sealed class DodgeEvent : SideEvent { public override string Type => "dodge"; }

    public sealed class DodgeJumpEvent : SideEvent { public override string Type => "dodgeJump"; }

    public sealed class AirDashEvent : SideEvent { public override string Type => "airDash"; }

    public sealed class EvadeEvent : SideEvent { public override string Type => "evade"; }

    public sealed class MissEvent : SideEvent { public override string Type => "miss"; }

    public sealed class ChargeEvent : SideEvent { public override string Type => "charge"; }

    public sealed class RingOutEvent : SideEvent { public override string Type => "ringout"; }

    public sealed class KoEvent : SideEvent { public override string Type => "ko"; }

    public sealed class CastStartEvent : SideEvent { public override string Type => "castStart"; public string MoveType; }

    public sealed class CastReleaseEvent : SideEvent { public override string Type => "castRelease"; }

    public sealed class CastCancelEvent : SideEvent { public override string Type => "castCancel"; }

    public sealed class BoostEvent : SideEvent { public override string Type => "boost"; public string Name; }

    public sealed class HealEvent : SideEvent { public override string Type => "heal"; public double Amount; }

    /// <summary>A move goes off (its wind-up is over).</summary>
    public sealed class MoveEvent : SideEvent { public override string Type => "move"; public int Index; public string Name; public MoveKind Kind; public string MoveType; public double X; public double Y; public double Z; }

    /// <summary>`Side` is hit `By` the other. `Down`: knocked down by a full combo.</summary>
    public sealed class HitEvent : SideEvent { public override string Type => "hit"; public int By; public double Amount; public bool Weakness; public bool Resisted; public string MoveType; public double X; public double Z; public bool Down; }

    /// <summary>A shot is gone: it hit, or (`Fizzle`) ran out, left the field or struck a tree.</summary>
    public sealed class BurstEvent : RealtimeEvent { public override string Type => "burst"; public int Id; public double X; public double Z; public string MoveType; public bool Fizzle; }

    public sealed class WeatherEvent : SideEvent { public override string Type => "weather"; public string Kind; public double Amount; }

    /// <summary>The field has closed in to this radius.</summary>
    public sealed class ZoneEvent : RealtimeEvent { public override string Type => "zone"; public double Radius; }

    public sealed class EndEvent : RealtimeEvent { public override string Type => "end"; public int? Winner; public bool TimeUp; }
}
