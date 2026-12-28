using Daftar.Application;
using Daftar.Domain;
using Daftar.Infrastructure;
using System.Text.Json;
using System.Net.Sockets;
using Microsoft.Extensions.Caching.Memory;

const string url = "http://127.0.0.1:5286";
const string identity = "Full-Oracle-Pdf-Extractor";
// Serialize simultaneous launches until the first server can answer the probe.
using var startup = new Mutex(false, "FullOraclePdfExtractor-5286-startup");
try
{
    if (!startup.WaitOne(TimeSpan.FromSeconds(15)))
    {
        Console.Error.WriteLine($"Startup still in progress. Check {url}");
        Environment.ExitCode = 2;
        return;
    }
}
catch (AbandonedMutexException) { /* We now own the mutex. */ }

WebApplication app;
try
{
    using var client = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false })
    { Timeout = TimeSpan.FromSeconds(3) };
    if (Probe(client) is bool recognized)
    {
        if (recognized) Console.WriteLine($"Already running at {url}");
        else
        {
            Console.Error.WriteLine($"Port 5286 is occupied or unresponsive. Check {url}.");
            Environment.ExitCode = 2;
        }
        return;
    }
    app = CreateApp(args);
    app.Urls.Add(url);
    app.Start();
}
finally { startup.ReleaseMutex(); }
app.WaitForShutdown();

// Only a refused connection indicates that the port is available.
static bool? Probe(HttpClient client)
{
    try { return client.GetStringAsync(url + "/health").GetAwaiter().GetResult() == identity; }
    catch (HttpRequestException ex) when (ex.InnerException is SocketException { SocketErrorCode: SocketError.ConnectionRefused })
    {
        return null;
    }
    catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return false; }
}

static WebApplication CreateApp(string[] args)
{
    var builder = WebApplication.CreateBuilder(args);
    builder.Services.AddMemoryCache();

    var root = Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, ".."));
    var connection = SqlServer.Local();
    var store = new SqlAccountStore(connection);
    builder.Services.AddSingleton<IFormRepository>(new SqlFormRepository(connection));
    builder.Services.AddSingleton<IAccountStore>(store);
    builder.Services.AddSingleton<IReportReader>(_ => new PythonReportReader(root));
    builder.Services.AddSingleton<IEmployeeRepository>(new SqlEmployeeRepository(connection));
    builder.Services.AddSingleton<EmployeeService>();
    builder.Services.AddSingleton<PayrollService>();
    builder.Services.AddSingleton<AccountService>();
    var app = builder.Build();
    var archive = app.Services.GetRequiredService<PayrollService>();
    AccountService Accounts() => app.Services.GetRequiredService<AccountService>();
    var options = JsonSerializerOptions.Web;
    var catalog = new Lazy<Inventory>(store.Examples, LazyThreadSafetyMode.PublicationOnly);
    app.Use(async (ctx, next) =>
    {
        try { await next(); }
        catch (Microsoft.Data.SqlClient.SqlException) when (!ctx.Response.HasStarted)
        {
            await Results.Text("تعذر الاتصال بقاعدة SQL Server. مقارنة الملفات متاحة دون السجل.", statusCode: 503).ExecuteAsync(ctx);
        }
        catch (StaleVersion) { ctx.Response.StatusCode = 409; }
        catch (InvalidChange e) { await Results.Text(e.Message, statusCode: 422).ExecuteAsync(ctx); }
    });
    app.Use(async (ctx, next) =>
    {
        if (ctx.Request.Host.Host != "127.0.0.1" || (ctx.Request.Method == "POST" &&
            ctx.Request.Headers.Origin.ToString() != "http://" + ctx.Request.Host.Value))
        {
            ctx.Response.StatusCode = 403; return;
        }
        ctx.Response.Headers.CacheControl = "no-store";
        await next();
    });
    app.UseDefaultFiles();
    app.UseStaticFiles();
    app.MapGet("/api", () => Results.Json(new { inventory = catalog.Value, state = Accounts().Current }));
    var cache = app.Services.GetRequiredService<IMemoryCache>();
    IResult AnalysisResult(Inventory result, FormInfo? saved)
    {
        result = AccountInventory.Expand(result);
        var id = Guid.NewGuid();
        cache.Set(id, result with { Analysis = null }, new MemoryCacheEntryOptions { SlidingExpiration = TimeSpan.FromMinutes(30) });
        return Results.Json(new { id, inventory = result, state = Accounts().Current, saved });
    }
    app.MapGet("/organization", (EmployeeService staff) => staff.Catalog());
    app.MapPost("/colleges", (UnitInput input, EmployeeService staff) => staff.AddCollege(input));
    app.MapPost("/departments", (UnitInput input, EmployeeService staff) => staff.AddDepartment(input));
    app.MapGet("/employees", (DateOnly date, EmployeeService staff) => staff.List(date));
    app.MapPost("/employees", (EmployeeCommand command, EmployeeService staff) => staff.Save(command));
    app.MapGet("/forms", () => archive.List());
    app.MapGet("/forms/{id}", (string id) => archive.Read(id) is { } value ?
        AnalysisResult(value.Inventory, value.Info) : Results.NotFound());

    app.MapGet("/forms/{id}/files/{index:int}", IResult (string id, int index, HttpResponse response) =>
    {
        var file = archive.FileFor(id, index);
        if (file == null) return Results.NotFound();
        var pdf = file.Name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase);
        response.Headers["X-Content-Type-Options"] = "nosniff";
        return Results.File(file.Bytes, pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            pdf ? null : file.Name, enableRangeProcessing: true);
    });
    app.MapPost("/forms/{id}", (string id, FormEdit edit) => { archive.Change(id, edit); return Results.Ok(); });
    // A comparison input is never archived, linked or cached across files.
    app.MapPost("/compare/read", async (HttpRequest request, CancellationToken token) =>
    {
        if (request.ContentType != "application/octet-stream" ||
            request.ContentLength is not (> 4 and <= 26214400)) return Results.BadRequest();
        var body = new byte[(int)request.ContentLength.Value];
        await request.Body.ReadExactlyAsync(body, token);
        try
        {
            var result = await archive.Analyze(new Upload(body, [body.Length], ""), null, token);
            return Results.Json(result.Inventory.Analysis);
        }
        catch (InvalidDataException e) { return Results.Text(e.Message, statusCode: 422); }
        catch (System.ComponentModel.Win32Exception) { return Results.Text("تعذر تشغيل Python على الخادم.", statusCode: 500); }
    });
    app.MapPost("/analyze", async (HttpRequest request, CancellationToken token) =>
    {
        try
        {
            if (request.ContentType is not ("application/pdf" or "application/octet-stream") ||
               request.ContentLength is not (> 4 and <= 26214400)) return Results.BadRequest();
            FormInput? input = null;
            if (request.Headers.TryGetValue("X-Save-Form", out var header))
            {
                input = JsonSerializer.Deserialize<FormInput>(Uri.UnescapeDataString(header.ToString()), options);
                if (input == null) return Results.BadRequest();
            }
            var sizes = request.Headers["X-Pdf-Sizes"].ToString();
            var body = new byte[(int)request.ContentLength.Value];
            var parts = sizes == "" ? [body.Length] : sizes.Split(',').Select(s => int.TryParse(s, out var n) ? n : 0).ToArray();
            await request.Body.ReadExactlyAsync(body, token);
            var result = await archive.Analyze(new Upload(body, parts, request.Headers["X-Excel-Columns"].ToString()), input, token);
            return AnalysisResult(result.Inventory, result.Saved);
        }
        catch (JsonException) { return Results.BadRequest(); }
        catch (InvalidDataException e) { return Results.Text(e.Message, statusCode: 422); }
        catch (System.ComponentModel.Win32Exception) { return Results.Text("تعذر تشغيل Python على الخادم.", statusCode: 500); }
    });
    app.MapGet("/source/{index:int}", IResult (int index) =>
    {
        var inventory = catalog.Value;
        if (index < 0 || index >= inventory.Rows.Length) return Results.NotFound();
        var path = Path.GetFullPath(inventory.Rows[index].Source, root);
        if (!path.StartsWith(Path.Combine(root, "PDF-Examples") + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
            || !path.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) return Results.NotFound();
        return Results.File(path, "application/pdf", enableRangeProcessing: true);
    });
    app.MapGet("/ledger/preview", () =>
    {
        var state = Accounts().Current;
        return Results.Json(new { state.Version, proposals = AccountService.Preview(state) });
    });
    app.MapPost("/ledger/build", (TreeBatch batch) => Results.Json(Accounts().Build(batch)));
    app.MapPost("/change", IResult (Change input) =>
    {

        var current = catalog.Value;
        if (input.Analysis is Guid id && (!cache.TryGetValue<Inventory>(id, out current) || current is null))
            return Results.StatusCode(410);
        return Results.Json(Accounts().Change(input, current));
    });
    app.MapGet("/health", () => Results.Text(identity));
    return app;
}
