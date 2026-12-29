using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Accounts.Me;

public sealed class UserDailyGoalReader(LearnOpsDbContext db) : IUserDailyGoalReader
{
    public Task<int?> GetDailyGoalAsync(Guid userId, CancellationToken cancellationToken = default) =>
        db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => (int?)u.DailyGoal)
            .FirstOrDefaultAsync(cancellationToken);
}
