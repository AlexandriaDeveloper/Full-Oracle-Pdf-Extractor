using System.Data;
using Daftar.Application;
using Daftar.Domain;
using Microsoft.Data.SqlClient;

namespace Daftar.Infrastructure;

public sealed class SqlEmployeeRepository(string connection) : IEmployeeRepository
{
    public const string Schema = """
        IF OBJECT_ID(N'dbo.Employees',N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.Employees (
                Id uniqueidentifier NOT NULL PRIMARY KEY,
                Name nvarchar(160) NOT NULL,
                Code nvarchar(32) NOT NULL UNIQUE,
                Nid nvarchar(14) NOT NULL,
                Version bigint NOT NULL
            );
            CREATE UNIQUE INDEX UX_Employees_Nid ON dbo.Employees(Nid) WHERE Nid IS NOT NULL;
        END;
        IF OBJECT_ID(N'dbo.EmployeeCareer',N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.EmployeeCareer (
                Id uniqueidentifier NOT NULL PRIMARY KEY,
                EmployeeId uniqueidentifier NOT NULL REFERENCES dbo.Employees(Id),
                Kind varchar(16) NOT NULL,
                Department nvarchar(160) NOT NULL,
                Category varchar(12) NOT NULL,
                ContractType varchar(16) NULL,
                Grade nvarchar(100) NOT NULL,
                EffectiveDate date NOT NULL,
                PromotionDate date NULL,
                DecisionNumber nvarchar(80) NULL,
                UNIQUE(EmployeeId,EffectiveDate),
                CHECK ((Kind='promotion' AND PromotionDate IS NOT NULL) OR
                       (Kind IN ('position','change') AND PromotionDate IS NULL)),
                CHECK ((Category='faculty' AND ContractType IS NULL) OR
                       (Category='staff' AND ContractType IS NOT NULL AND ContractType IN ('permanent','reward')))
            );
        END;
        IF OBJECT_ID(N'dbo.Colleges',N'U') IS NULL
            CREATE TABLE dbo.Colleges(Id uniqueidentifier PRIMARY KEY, Name nvarchar(160) NOT NULL UNIQUE);
        IF OBJECT_ID(N'dbo.Departments',N'U') IS NULL
            CREATE TABLE dbo.Departments(Id uniqueidentifier PRIMARY KEY,
                CollegeId uniqueidentifier NOT NULL REFERENCES dbo.Colleges(Id),
                Name nvarchar(160) NOT NULL, UNIQUE(CollegeId,Name));
        IF COL_LENGTH('dbo.EmployeeCareer','DepartmentId') IS NULL
            ALTER TABLE dbo.EmployeeCareer ADD DepartmentId uniqueidentifier NULL REFERENCES dbo.Departments(Id);
        IF COL_LENGTH('dbo.EmployeeCareer','JobGroup') IS NULL
            ALTER TABLE dbo.EmployeeCareer ADD JobGroup nvarchar(60) NULL;
        IF OBJECT_ID(N'dbo.CK_Employees_Nid',N'C') IS NULL
            ALTER TABLE dbo.Employees WITH NOCHECK ADD CONSTRAINT CK_Employees_Nid
                CHECK(Nid IS NOT NULL AND LEN(Nid)=14 AND Nid COLLATE Latin1_General_100_BIN2 NOT LIKE N'%[^0-9]%');
        IF OBJECT_ID(N'dbo.CK_EmployeeCareer_Department',N'C') IS NULL
            EXEC(N'ALTER TABLE dbo.EmployeeCareer WITH NOCHECK ADD CONSTRAINT CK_EmployeeCareer_Department CHECK(DepartmentId IS NOT NULL)');
        """;

    public List<College> Colleges()
    {
        using var db = SqlServer.Open(connection);
        using var cmd = new SqlCommand("SELECT Id,Name FROM dbo.Colleges ORDER BY Name", db);
        using var r = cmd.ExecuteReader();
        var result = new List<College>();
        while (r.Read()) result.Add(new(r.GetGuid(0), r.GetString(1)));
        return result;
    }

    public List<Department> Departments()
    {
        using var db = SqlServer.Open(connection);
        using var cmd = new SqlCommand("SELECT Id,CollegeId,Name FROM dbo.Departments ORDER BY Name", db);
        using var r = cmd.ExecuteReader();
        var result = new List<Department>();
        while (r.Read()) result.Add(new(r.GetGuid(0), r.GetGuid(1), r.GetString(2)));
        return result;
    }

    public void Add(College college) => AddUnit(college.Id, college.Name, null);
    public void Add(Department department) => AddUnit(department.Id, department.Name, department.CollegeId);

    private void AddUnit(Guid id, string name, Guid? college)
    {
        using var db = SqlServer.Open(connection);
        using var cmd = new SqlCommand(college.HasValue
            ? "INSERT dbo.Departments(Id,CollegeId,Name) VALUES(@id,@college,@name)"
            : "INSERT dbo.Colleges(Id,Name) VALUES(@id,@name)", db);
        cmd.Parameters.AddWithValue("@id", id);
        cmd.Parameters.AddWithValue("@name", name);
        if (college.HasValue) cmd.Parameters.AddWithValue("@college", college.Value);
        try { cmd.ExecuteNonQuery(); }
        catch (SqlException ex) when (ex.Number is 2601 or 2627)
        {
            throw new InvalidChange(college.HasValue ? "هذا القسم مسجل في نفس الكلية." : "هذه الكلية مسجلة بالفعل.");
        }
    }

    public List<Employee> Read(Guid? id = null)
    {
        using var db = SqlServer.Open(connection);
        using var cmd = new SqlCommand("""
            SELECT e.Id,e.Version,e.Name,e.Code,e.Nid,c.Id,c.Kind,c.Department,c.Category,c.ContractType,
                   c.Grade,c.EffectiveDate,c.PromotionDate,c.DecisionNumber,d.CollegeId,c.DepartmentId,f.Name,c.JobGroup
            FROM dbo.Employees e JOIN dbo.EmployeeCareer c ON c.EmployeeId=e.Id
            LEFT JOIN dbo.Departments d ON d.Id=c.DepartmentId LEFT JOIN dbo.Colleges f ON f.Id=d.CollegeId
            WHERE @id IS NULL OR e.Id=@id ORDER BY e.Name,e.Id,c.EffectiveDate DESC
            """, db);
        cmd.Parameters.Add("@id", SqlDbType.UniqueIdentifier).Value = (object?)id ?? DBNull.Value;
        using var r = cmd.ExecuteReader();
        var result = new List<Employee>();
        var entries = new List<CareerEntry>();
        string? Optional(int i) => r.IsDBNull(i) ? null : r.GetString(i);
        while (r.Read())
        {
            var employeeId = r.GetGuid(0);
            if (result.Count == 0 || result[^1].Id != employeeId)
            {
                entries = [];
                result.Add(new(employeeId, r.GetInt64(1), new(r.GetString(2), r.GetString(3), Optional(4)), entries));
            }
            entries.Add(new(r.GetGuid(5), r.GetString(6), r.GetString(7), r.GetString(8), Optional(9), r.GetString(10),
                DateOnly.FromDateTime(r.GetDateTime(11)), r.IsDBNull(12) ? null : DateOnly.FromDateTime(r.GetDateTime(12)), Optional(13),
                r.IsDBNull(14) ? null : r.GetGuid(14), r.IsDBNull(15) ? null : r.GetGuid(15), Optional(16), Optional(17)));
        }
        return result;
    }

    public void Save(Employee employee, Guid? changedEntry)
    {
        using var db = SqlServer.Open(connection);
        using var tx = db.BeginTransaction();
        using var cmd = new SqlCommand("", db, tx);
        cmd.CommandText = employee.Version == 1
            ? "INSERT dbo.Employees(Id,Name,Code,Nid,Version) VALUES(@id,@name,@code,@nid,1)"
            : "UPDATE dbo.Employees SET Name=@name,Code=@code,Nid=@nid,Version=Version+1 WHERE Id=@id AND Version=@previous";
        cmd.Parameters.AddWithValue("@previous", employee.Version - 1);
        cmd.Parameters.AddWithValue("@id", employee.Id);
        cmd.Parameters.AddWithValue("@name", employee.Identity.Name);
        cmd.Parameters.AddWithValue("@code", employee.Identity.Code);
        cmd.Parameters.Add("@nid", SqlDbType.NVarChar, 14).Value = (object?)employee.Identity.Nid ?? DBNull.Value;
        try
        {
            if (cmd.ExecuteNonQuery() != 1) throw new StaleVersion();
        }
        catch (SqlException ex) when (ex.Number is 2601 or 2627)
        {
            throw new InvalidChange("الكود أو الرقم القومي مسجل لموظف آخر. افتح الملف الموجود.");
        }
        if (changedEntry.HasValue)
        {
            var e = employee.History.Single(x => x.Id == changedEntry);
            cmd.CommandText = """
                UPDATE dbo.EmployeeCareer SET Kind=@kind,Department=@dept,DepartmentId=@deptId,JobGroup=@groupName,Category=@category,
                    ContractType=@contract,Grade=@grade,EffectiveDate=@effective,PromotionDate=@promotion,DecisionNumber=@decision
                WHERE EmployeeId=@id AND Id=@entry;
                IF @@ROWCOUNT=0
                    INSERT dbo.EmployeeCareer(Id,EmployeeId,Kind,Department,DepartmentId,JobGroup,Category,ContractType,Grade,EffectiveDate,PromotionDate,DecisionNumber)
                    VALUES(@entry,@id,@kind,@dept,@deptId,@groupName,@category,@contract,@grade,@effective,@promotion,@decision);
                """;
            cmd.Parameters.AddWithValue("@entry", changedEntry.Value);
            cmd.Parameters.AddWithValue("@kind", e.Kind);
            cmd.Parameters.AddWithValue("@dept", e.Department);
            cmd.Parameters.AddWithValue("@deptId", e.DepartmentId!.Value);
            cmd.Parameters.Add("@groupName", SqlDbType.NVarChar, 60).Value = (object?)e.JobGroup ?? DBNull.Value;
            cmd.Parameters.AddWithValue("@category", e.Category);
            cmd.Parameters.Add("@contract", SqlDbType.VarChar, 16).Value = (object?)e.Contract ?? DBNull.Value;
            cmd.Parameters.AddWithValue("@grade", e.Grade);
            cmd.Parameters.Add("@effective", SqlDbType.Date).Value = e.EffectiveDate.ToDateTime(TimeOnly.MinValue);
            cmd.Parameters.Add("@promotion", SqlDbType.Date).Value = (object?)e.PromotionDate?.ToDateTime(TimeOnly.MinValue) ?? DBNull.Value;
            cmd.Parameters.Add("@decision", SqlDbType.NVarChar, 80).Value = (object?)e.DecisionNumber ?? DBNull.Value;
            cmd.ExecuteNonQuery();
        }
        tx.Commit();
    }
}
