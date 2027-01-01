using System;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Networking;

namespace Anthropomorphic.Game.Server
{
    /// <summary>Something the player can read and act on: the server is off, the key is wrong…</summary>
    public sealed class ServerException : Exception
    {
        public readonly bool KeyRefused;

        /// <summary>What the server answered (404…), or 0.</summary>
        public readonly long Code;

        public ServerException(string message, bool keyRefused = false, long code = 0) : base(message) => (KeyRefused, Code) = (keyRefused, code);
    }

    /// <summary>The Pokédex on this PC (or another at home): every request the game makes goes through here.</summary>
    public sealed class GameServer
    {
        public const string Api = "/api/v1/game";
        private const string AddressSetting = "server.address", KeySetting = "server.key";
        private static readonly Version Needed = new Version(1, 1);
        private static readonly JsonSerializerSettings Json = new JsonSerializerSettings { NullValueHandling = NullValueHandling.Ignore, DateParseHandling = DateParseHandling.None };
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

        public async Awaitable<T> Get<T>(string path) => Read<T>(path, await GetBytes(path));

        public async Awaitable<byte[]> GetBytes(string path)
        {
            using var request = UnityWebRequest.Get(path.Contains("://") ? path : Address + path);
            return await Ask(request, path);
        }

        /// <summary>A map can be large: `body` is put together, and the answer read, away from the frames.</summary>
        public Awaitable<T> Post<T>(string path, Func<JObject> body) => Send<T>(UnityWebRequest.kHttpVerbPOST, path, body);

        public Awaitable<T> Put<T>(string path, Func<JObject> body) => Send<T>(UnityWebRequest.kHttpVerbPUT, path, body);

        private async Awaitable<T> Send<T>(string how, string path, Func<JObject> body)
        {
            await Awaitable.BackgroundThreadAsync();
            byte[] text = Encoding.UTF8.GetBytes(body().ToString(Formatting.None));
            await Awaitable.MainThreadAsync();
            using var request = new UnityWebRequest(Address + path, how)
            {
                uploadHandler = new UploadHandlerRaw(text) { contentType = "application/json" },
                downloadHandler = new DownloadHandlerBuffer(),
            };
            byte[] answer = await Ask(request, path);
            await Awaitable.BackgroundThreadAsync();
            try { return Read<T>(path, answer); }
            finally { await Awaitable.MainThreadAsync(); }
        }

        private static T Read<T>(string path, byte[] body)
        {
            try { return JsonConvert.DeserializeObject<T>(Encoding.UTF8.GetString(body), Json); }
            catch (JsonException e) { throw new ServerException($"The Pokédex gave an answer the game can't read ({path}): {e.Message}"); }
        }

        private async Awaitable<byte[]> Ask(UnityWebRequest request, string path)
        {
            // (The key only ever goes to the Pokédex itself, never to an address an answer names.)
            if (!path.Contains("://") && key != "") request.SetRequestHeader("Authorization", "Bearer " + key);
            request.timeout = 60;
            await Awaitable.FromAsyncOperation(request.SendWebRequest());
            if (request.result == UnityWebRequest.Result.Success) return request.downloadHandler.data;
            if (request.responseCode == 401) throw new ServerException("The Pokédex doesn't know this key. Make a new one there: Profile → Connected programs.", true);
            if (request.responseCode == 0) throw new ServerException($"No Pokédex at {Address}. Is it open on this PC?");
            throw new ServerException(Reason(request) ?? $"The Pokédex answered {request.responseCode} for {path}.", code: request.responseCode);
        }

        private static string Reason(UnityWebRequest request)
        {
            try { return JsonConvert.DeserializeObject<ErrorAnswer>(request.downloadHandler?.text ?? "")?.Error is { Length: > 0 } text ? text : null; }
            catch (JsonException) { return null; }
        }
    }
}
