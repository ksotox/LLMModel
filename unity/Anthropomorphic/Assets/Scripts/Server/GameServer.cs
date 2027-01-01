using System;
using System.Text;
using Newtonsoft.Json;
using UnityEngine;
using UnityEngine.Networking;

namespace Anthropomorphic.Game.Server
{
    /// <summary>Something the player can read and act on: the server is off, the key is wrong…</summary>
    public sealed class ServerException : Exception
    {
        public readonly bool KeyRefused;

        public ServerException(string message, bool keyRefused = false) : base(message) => KeyRefused = keyRefused;
    }

    /// <summary>The Pokédex on this PC (or another at home): every request the game makes goes through here.</summary>
    public sealed class GameServer
    {
        public const string Api = "/api/v1/game";
        private const string AddressSetting = "server.address", KeySetting = "server.key";
        private static readonly Version Needed = new Version(1, 1);
        private static readonly JsonSerializerSettings Json = new JsonSerializerSettings { NullValueHandling = NullValueHandling.Ignore };
        private readonly string key;

        public GameServer(string address, string key)
        {
            address = (address ?? "").Trim().TrimEnd('/');
            Address = address.Contains("://") ? address : "http://" + address;
            this.key = (key ?? "").Trim();
        }

        public string Address { get; }

        public static string SavedAddress => PlayerPrefs.GetString(AddressSetting, "http://127.0.0.1:3000");

        public static string SavedKey => PlayerPrefs.GetString(KeySetting, "");

        public void Remember()
        {
            PlayerPrefs.SetString(AddressSetting, Address);
            PlayerPrefs.SetString(KeySetting, key);
            PlayerPrefs.Save();
        }

        /// <summary>Says hello: is it there, does it know the key, is it new enough?</summary>
        public async Awaitable<GameInfo> Connect()
        {
            var info = await Get<GameInfo>(Api);
            if (!Version.TryParse(info.Contract, out var version) || version < Needed)
                throw new ServerException("This Pokédex is older than the game. Open the Pokédex once so it updates itself, then try again.");
            return info;
        }

        public async Awaitable<T> Get<T>(string path)
        {
            byte[] body = await GetBytes(path);
            try { return JsonConvert.DeserializeObject<T>(Encoding.UTF8.GetString(body), Json); }
            catch (JsonException e) { throw new ServerException($"The Pokédex gave an answer the game can't read ({path}): {e.Message}"); }
        }

        public async Awaitable<byte[]> GetBytes(string path)
        {
            using var request = UnityWebRequest.Get(path.Contains("://") ? path : Address + path);
            // (The key only ever goes to the Pokédex itself, never to an address an answer names.)
            if (!path.Contains("://") && key != "") request.SetRequestHeader("Authorization", "Bearer " + key);
            request.timeout = 60;
            await Awaitable.FromAsyncOperation(request.SendWebRequest());
            if (request.result == UnityWebRequest.Result.Success) return request.downloadHandler.data;
            if (request.responseCode == 401) throw new ServerException("The Pokédex doesn't know this key. Make a new one there: Profile → Connected programs.", true);
            if (request.responseCode == 0) throw new ServerException($"No Pokédex at {Address}. Is it open on this PC?");
            throw new ServerException(Reason(request) ?? $"The Pokédex answered {request.responseCode} for {path}.");
        }

        private static string Reason(UnityWebRequest request)
        {
            try { return JsonConvert.DeserializeObject<ErrorAnswer>(request.downloadHandler?.text ?? "")?.Error is { Length: > 0 } text ? text : null; }
            catch (JsonException) { return null; }
        }
    }
}
