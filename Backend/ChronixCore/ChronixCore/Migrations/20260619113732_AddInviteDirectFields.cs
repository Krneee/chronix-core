using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ChronixCore.Migrations
{
    /// <inheritdoc />
    public partial class AddInviteDirectFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Status",
                table: "Invites",
                type: "longtext",
                nullable: false)
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.AddColumn<int>(
                name: "TargetUserId",
                table: "Invites",
                type: "int",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Invites_TargetUserId",
                table: "Invites",
                column: "TargetUserId");

            migrationBuilder.AddForeignKey(
                name: "FK_Invites_Users_TargetUserId",
                table: "Invites",
                column: "TargetUserId",
                principalTable: "Users",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Invites_Users_TargetUserId",
                table: "Invites");

            migrationBuilder.DropIndex(
                name: "IX_Invites_TargetUserId",
                table: "Invites");

            migrationBuilder.DropColumn(
                name: "Status",
                table: "Invites");

            migrationBuilder.DropColumn(
                name: "TargetUserId",
                table: "Invites");
        }
    }
}
