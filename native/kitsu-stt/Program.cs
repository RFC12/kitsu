using System;
using System.IO;
using System.Threading;
using System.Collections.Generic;
using System.Windows.Forms;
using Windows.Foundation;
using Windows.Globalization;
using Windows.Media.SpeechRecognition;

// Ayudante de voz nativo de Kitsu: usa el motor MODERNO de Windows (OneCore / WinRT),
// que SÍ funciona en Windows 10/11 (a diferencia del System.Speech clásico, ausente en Win11).
// Reconocimiento continuo de dictado en español. Protocolo por stdout:
//   __READY__<idioma>   listo y escuchando
//   HEARD:<texto>       frase reconocida
//   __NOENGINE__ / __NOMIC__   fallo de motor o de micrófono
// Necesita el .NET Desktop Runtime 8 y el paquete de voz del idioma instalado en Windows.
class Program
{
    static SpeechRecognizer rec;
    static T RunSync<T>(IAsyncOperation<T> op) { var t = op.AsTask(); while (!t.IsCompleted) { Application.DoEvents(); Thread.Sleep(10); } return t.Result; }
    static void RunSync(IAsyncAction op) { var t = op.AsTask(); while (!t.IsCompleted) { Application.DoEvents(); Thread.Sleep(10); } }
    static SpeechRecognizer TryLang(string tag) { try { return new SpeechRecognizer(new Language(tag)); } catch { return null; } }

    [STAThread]
    static int Main(string[] args)
    {
        try { Console.OutputEncoding = System.Text.Encoding.UTF8; } catch { }
        var w = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true }; Console.SetOut(w);

        var order = new List<string>();
        if (args.Length > 0 && !string.IsNullOrWhiteSpace(args[0])) order.Add(args[0]);
        order.AddRange(new[] { "es-ES", "es-MX", "es-CO", "es-419", "es-US" });
        try
        {
            foreach (var tag in order) { rec = TryLang(tag); if (rec != null) break; }
            if (rec == null) { try { rec = new SpeechRecognizer(); } catch { } }
            if (rec == null) { Console.WriteLine("__NOENGINE__ sin idioma"); return 1; }

            rec.Constraints.Add(new SpeechRecognitionTopicConstraint(SpeechRecognitionScenario.Dictation, "dictation"));
            var cr = RunSync(rec.CompileConstraintsAsync());
            if (cr.Status != SpeechRecognitionResultStatus.Success) { Console.WriteLine("__NOENGINE__ compile=" + cr.Status); return 1; }

            rec.ContinuousRecognitionSession.ResultGenerated += (s, e) =>
            {
                try
                {
                    var r = e.Result;
                    if (r != null && !string.IsNullOrWhiteSpace(r.Text) && r.Confidence != SpeechRecognitionConfidence.Rejected)
                        Console.WriteLine("HEARD:" + r.Text);
                }
                catch { }
            };
            // si la sesión se detiene sola, reanudar
            rec.ContinuousRecognitionSession.Completed += (s, e) => { try { var _ = rec.ContinuousRecognitionSession.StartAsync(); } catch { } };

            try { RunSync(rec.ContinuousRecognitionSession.StartAsync()); }
            catch (Exception ex) { Console.WriteLine("__NOMIC__ " + ex.Message); return 2; }

            Console.WriteLine("__READY__" + rec.CurrentLanguage.LanguageTag);
            Application.Run();   // bombea mensajes (los eventos de voz llegan aquí)
            return 0;
        }
        catch (Exception ex) { Console.WriteLine("__NOENGINE__ " + ex.Message); return 1; }
    }
}
