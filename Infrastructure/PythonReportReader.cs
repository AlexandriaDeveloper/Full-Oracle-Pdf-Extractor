using Daftar.Application;
using System.Diagnostics;
using System.Text.Json;
namespace Daftar.Infrastructure;

public sealed class PythonReportReader(string root) : IReportReader
{
    private static readonly SemaphoreSlim Worker = new(1);
    public async Task<Inventory> Read(Upload upload, CancellationToken aborted)
    {
        var sizes = string.Join(",", upload.Sizes);
        var columns = upload.Columns;
        if (!await Worker.WaitAsync(0, aborted)) throw new InvalidDataException("يجري تحليل ملف آخر. أعد المحاولة بعد انتهائه.");
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(aborted);
            timeout.CancelAfter(TimeSpan.FromMinutes(3));
            var token = timeout.Token;
            using var process = Process.Start(new ProcessStartInfo("python")
            {
                WorkingDirectory = root,
                ArgumentList = { "-I", "-X", "utf8", "scan.py", "--stdin", sizes, columns },
                StandardOutputEncoding = System.Text.Encoding.UTF8,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            })!;
            try
            {
                var output = process.StandardOutput.ReadToEndAsync(token);
                var errors = process.StandardError.ReadToEndAsync(token);
                await using (var pipe = process.StandardInput.BaseStream)
                {
                    await pipe.WriteAsync(upload.Bytes, token);
                }
                await process.WaitForExitAsync(token);
                if ((await errors).Contains("No module named 'fitz'"))
                    throw new InvalidDataException("مكتبة PyMuPDF غير متاحة في بيئة Python.");
                if (process.ExitCode == 3) throw new InvalidDataException("الملف محمي بكلمة مرور. اختر نسخة مفتوحة.");
                if (process.ExitCode == 5) throw new InvalidDataException("تعذر استيراد Excel. اختر XLSX سليمًا وغير محمي بحد أقصى 50 ألف صف و256 عمودًا للورقة.");
                if (process.ExitCode == 6) throw new InvalidDataException("مكتبة openpyxl غير متاحة في بيئة Python.");
                if (process.ExitCode != 0) throw new InvalidDataException("تعذر قراءة الملف. تحقق من سلامة مستند PDF.");
                return JsonSerializer.Deserialize<Inventory>(await output, JsonSerializerOptions.Web)!;
            }
            catch (OperationCanceledException) when (!aborted.IsCancellationRequested)
            {
                throw new InvalidDataException("تجاوز التحليل ثلاث دقائق. جرّب ملفًا أصغر.");
            }
            finally { if (!process.HasExited) process.Kill(); }
        }
        finally { Worker.Release(); }
    }
}
