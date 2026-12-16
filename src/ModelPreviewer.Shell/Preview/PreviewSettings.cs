using System;
using System.Globalization;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace ModelPreviewer.Shell.Preview
{
    [DataContract]
    public sealed class PreviewSettings
    {
        [DataMember(Name = "padding")]
        private int? padding;

        [DataMember(Name = "autoRotate")]
        private bool autoRotate;

        public int Padding => Math.Max(0, Math.Min(40, padding ?? 12));
        public bool AutoRotate => autoRotate;

        public PreviewSettings(int? padding = null, bool autoRotate = false)
        {
            this.padding = padding;
            this.autoRotate = autoRotate;
        }

        public string ToQueryString() => "&padding=" + Padding.ToString(CultureInfo.InvariantCulture) +
            "&autoRotate=" + (AutoRotate ? "true" : "false");

        [DataContract]
        private sealed class Document
        {
            [DataMember(Name = "preview")]
            public PreviewSettings Preview;
        }

        [DataContract]
        internal sealed class Message
        {
            [DataMember(Name = "source")]
            public string Source { get; set; }
            [DataMember(Name = "type")]
            public string Type { get; set; }
            [DataMember(Name = "request")]
            public int? Request { get; set; }
            [DataMember(Name = "padding")]
            public int? Padding { get; set; }
            [DataMember(Name = "autoRotate")]
            public bool? AutoRotate { get; set; }
            [DataMember(Name = "software")]
            public bool? Software { get; set; }

            [DataMember(Name = "gesture")]
            public int Gesture { get; set; }
            [DataMember(Name = "dx")]
            public int Dx { get; set; }
            [DataMember(Name = "dy")]
            public int Dy { get; set; }

            internal PreviewSettings Settings => Type == "settings" && Padding.HasValue && AutoRotate.HasValue
                ? new PreviewSettings(Padding, AutoRotate.Value) : null;
        }

        public static PreviewSettings Read(Stream input)
        {
            try
            {
                var document = (Document)new DataContractJsonSerializer(typeof(Document)).ReadObject(input);
                return document?.Preview ?? new PreviewSettings();
            }
            catch (SerializationException) { return new PreviewSettings(); }
        }

        public void Write(Stream output)
        {
            new DataContractJsonSerializer(typeof(Document)).WriteObject(output,
                new Document { Preview = new PreviewSettings(Padding, AutoRotate) });
        }

        public static PreviewSettings FromMessage(string json) => ReadViewerMessage(json)?.Settings;

        internal static Message ReadViewerMessage(string json)
        {
            if (string.IsNullOrEmpty(json) || json.Length > 4096) return null;
            try
            {
                using (var input = new MemoryStream(Encoding.UTF8.GetBytes(json)))
                {
                    var message = (Message)new DataContractJsonSerializer(typeof(Message)).ReadObject(input);
                    return message?.Source == "model-previewer" ? message : null;
                }
            }
            catch (SerializationException) { return null; }
        }
    }

    internal static class PreviewSettingsStore
    {
        private static readonly string FilePath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ModelPreviewer", "settings.json");
        private static readonly object WriteGate = new object();
        private static readonly Timer Debounce = new Timer(Save);
        private static PreviewSettings pending;

        public static Task<PreviewSettings> ReadAsync() => Task.Run(() =>
        {
            var value = Volatile.Read(ref pending);
            if (value != null) return value;
            try
            {
                using (var input = File.OpenRead(FilePath)) return input.Length <= 16384 ? PreviewSettings.Read(input) : new PreviewSettings();
            }
            catch (IOException) { return new PreviewSettings(); }
            catch (UnauthorizedAccessException) { return new PreviewSettings(); }
        });

        public static void Queue(PreviewSettings value)
        {
            Volatile.Write(ref pending, value);
            Debounce.Change(250, Timeout.Infinite);
        }

        public static void Flush()
        {
            if (Volatile.Read(ref pending) != null) Debounce.Change(0, Timeout.Infinite);
        }

        private static void Save(object state)
        {
            lock (WriteGate)
            {
                var value = Volatile.Read(ref pending);
                if (value == null) return;
                var temporary = FilePath + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(FilePath));
                    using (var output = File.Create(temporary)) value.Write(output);
                    if (File.Exists(FilePath)) File.Replace(temporary, FilePath, null);
                    else File.Move(temporary, FilePath);
                    Interlocked.CompareExchange(ref pending, null, value);
                }
                catch (Exception ex) { PreviewLog.Error("保存预览设置", ex); }
                finally
                {
                    try { File.Delete(temporary); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                }
            }
        }
    }
}
