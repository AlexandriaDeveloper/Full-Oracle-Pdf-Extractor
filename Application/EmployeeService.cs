using Daftar.Domain;
namespace Daftar.Application;

public interface IEmployeeRepository
{
    List<College> Colleges();
    List<Department> Departments();
    void Add(College college);
    void Add(Department department);
    List<Employee> Read(Guid? id = null);
    void Save(Employee employee, Guid? changedEntry);
}

public record UnitInput(string Name, Guid? CollegeId = null);
public record EmployeeCommand(Guid? Id, long Version, EmployeeIdentity? Identity, CareerEntry? Entry);
public record EmployeeView(Employee Employee, CareerEntry? Current);

public sealed class EmployeeService(IEmployeeRepository repository)
{
    public IEnumerable<EmployeeView> List(DateOnly date) =>
        repository.Read().Select(e => new EmployeeView(e, e.At(date)));

    public object Catalog() => new
    {
        colleges = repository.Colleges(),
        departments = repository.Departments(),
        faculty = CareerCatalog.Faculty,
        groups = CareerCatalog.Staff
    };

    public College AddCollege(UnitInput input)
    {
        var c = new College(Guid.NewGuid(), CareerCatalog.UnitName(input.Name));
        repository.Add(c);
        return c;
    }

    public Department AddDepartment(UnitInput input)
    {
        var college = repository.Colleges().SingleOrDefault(c => c.Id == input.CollegeId)
            ?? throw new InvalidChange("اختر كلية مسجّلة.");
        var d = new Department(Guid.NewGuid(), college.Id, CareerCatalog.UnitName(input.Name));
        repository.Add(d);
        return d;
    }

    public Employee Save(EmployeeCommand command)
    {
        if (command.Entry is { } change)
        {
            var college = repository.Colleges().SingleOrDefault(c => c.Id == change.CollegeId)
                ?? throw new InvalidChange("اختر الكلية من الدليل.");
            var department = repository.Departments().SingleOrDefault(d => d.Id == change.DepartmentId && d.CollegeId == college.Id)
                ?? throw new InvalidChange("اختر قسمًا تابعًا للكلية المحددة.");
            command = command with { Entry = change with { College = college.Name, Department = department.Name } };
        }
        Employee next;
        if (command.Id is null)
        {
            if (command.Version != 0 || command.Identity is null || command.Entry is null || command.Entry.Id != null)
                throw new InvalidChange("أدخل بيانات الموظف وأول حركة وظيفية.");
            next = Employee.Create(command.Identity, command.Entry);
        }
        else
        {
            var current = repository.Read(command.Id).SingleOrDefault() ?? throw new StaleVersion();
            if (current.Version != command.Version) throw new StaleVersion();
            next = (command.Identity, command.Entry) switch
            {
                ({ } identity, null) => current.CorrectIdentity(identity),
                (null, { } entry) => current.Record(entry),
                _ => throw new InvalidChange("اختر تعديل الهوية أو تسجيل حركة وظيفية.")
            };
        }
        var entryId = command.Entry is null ? null : next.History.Single(x => x.EffectiveDate == command.Entry.EffectiveDate).Id;
        repository.Save(next, entryId);
        return next;
    }
}
