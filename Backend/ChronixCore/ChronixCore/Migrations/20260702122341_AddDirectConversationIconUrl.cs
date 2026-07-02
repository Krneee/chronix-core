using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ChronixCore.Migrations
{
    /// <inheritdoc />
    public partial class AddDirectConversationIconUrl : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "IconUrl",
                table: "DirectConversations",
                type: "longtext",
                nullable: true)
                .Annotation("MySql:CharSet", "utf8mb4");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "IconUrl",
                table: "DirectConversations");
        }
    }
}
